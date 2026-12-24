// Types shared between server (collectors, registry) and UI.

import type { FsTrend } from './disk-usage'

export type Health = 'ok' | 'warn' | 'bad' | 'unknown'

export interface SourceStatus {
  ok: boolean
  error?: string
  updatedAt?: number
}

export interface HostInfo {
  hostname: string
  os: string
  kernel: string
  systemdVersion?: string
  podmanVersion?: string
  uptimeSec: number
  cpuCores: number
  cpuModel?: string
}

export interface SystemMetrics {
  ts: number
  cpu: number // 0..1
  load: [number, number, number]
  memTotal: number // bytes
  memUsed: number // bytes
  temp?: { celsius: number; sensor: string }
  net: { rx: number; tx: number; iface: string; speedMbps?: number } // bytes/s
  gpus?: GpuMetrics[]
  /** Estimated power of the whole server, watts (Hardware → Power). */
  powerW?: number
}

export interface GpuMetrics {
  id: string // card0, nvidia0
  name: string
  vendor: 'nvidia' | 'amd' | 'intel' | 'other'
  /** Load 0..1; for Intel iGPUs the current/maximum clock (no load counter without root). */
  util?: number
  utilKind: 'load' | 'clock'
  memUsed?: number // bytes
  memTotal?: number
  tempC?: number
  powerW?: number
  freqMhz?: number
}

/** Stored metrics (metric_samples.metric). */
export const METRICS = ['cpu', 'ram', 'temp', 'net_rx', 'net_tx', 'gpu_util', 'gpu_mem', 'gpu_temp', 'power'] as const
export type MetricName = (typeof METRICS)[number]
export const HISTORY_RANGES = { '1h': 3600_000, '6h': 6 * 3600_000, '24h': 24 * 3600_000, '7d': 7 * 24 * 3600_000 } as const
export type HistoryRange = keyof typeof HISTORY_RANGES
/** [ts, value] pairs per metric, averaged into buckets. */
export type MetricHistory = Partial<Record<MetricName, [number, number][]>>

export interface Disk {
  dev: string
  path: string
  mount: string
  fstype: string
  size: number
  used: number
  tempC?: number
  /** Temperature from the last SMART read (every 30 min) when the kernel has no sensor for the disk. */
  tempFromSmart?: boolean
  role: string
  /** Physical disks underneath (sda for sda1; several for RAID/LVM over more disks). */
  disks?: string[]
  /** Growth over the last 30 days and when it is full at that pace. */
  trend?: FsTrend
}

export interface ContainerPort {
  hostIp?: string
  hostPort: number
  containerPort: number
  protocol: string
}

export interface Container {
  id: string
  name: string
  image: string
  state: string // running, exited, created, paused …
  health?: 'healthy' | 'unhealthy' | 'starting'
  status: string
  labels: Record<string, string>
  ports: ContainerPort[]
  networks: string[]
  aliases: string[]
  ips: string[]
  unit?: string // PODMAN_SYSTEMD_UNIT
  /** A rootless container: whose it is, and the unit in that user's systemd. Its name is `name@user`. */
  rootless?: { user: string; unit?: string }
  cpu?: number // percent of one host (0..100)
  memUsage?: number // bytes
  cpuHistory: number[] // percent, oldest first
}

export type UnitKind = 'quadlet' | 'service' | 'timer' | 'socket' | 'other'

export interface Unit {
  name: string
  description: string
  load: string
  active: string // active, inactive, failed, activating …
  sub: string // running, dead, exited, waiting …
  kind: UnitKind
  /** e.g. jellyfin.container (sub/x.container one directory deep); boot: a target wants the unit ([Install] in the file). */
  quadlet?: { file: string; type: string; boot?: boolean }
  type?: string // Type= (simple, oneshot, notify …)
  result?: string // success, oom-kill, exit-code …
  exitStatus?: number
  memory?: number
  memoryMax?: number
  since?: number // ms epoch of last state change
  unitFileState?: string // enabled, disabled, static …
  /** `repeats`: runs again some time after its last run (OnUnitActiveSec, OnUnitInactiveSec), not only once after the boot. */
  timer?: { calendar?: string; repeats?: boolean; next?: number; last?: number; unit?: string }
  /** Sockets: where they listen ("/run/podman/podman.sock (Stream)", "[::]:22 (Stream)") and the unit they start. */
  socket?: { listen: string[]; triggers?: string }
  /** Transient unit of a Podman healthcheck (<container id>-<random>.service/.timer): the container it checks. */
  healthcheck?: { container: string }
}

export type IconRef = { kind: 'dash'; slug: string } | { kind: 'favicon'; key: string } | { kind: 'glyph'; glyph: string }

export interface Service {
  key: string
  name: string
  url: string
  host: string
  group: string
  icon: IconRef
  iconFallback: string // glyph used when an image icon fails to load
  color: string
  health: Health
  healthNote?: string
  container?: string
  unit?: string
  source: 'caddy' | 'label' | 'manual'
  /** Values set in the UI (service_overrides); empty fields follow discovery. */
  overridden?: { name?: string; group?: string; url?: string; icon?: string }
  /** Direct upstream (e.g. http://10.88.0.5:8096), probed when the public URL is not reachable from the server itself. */
  probe?: string
  manualId?: number
  healthCheck?: boolean // manual links: whether the URL is checked
  pinned?: boolean
}

export interface ServiceGroup {
  name: string
  note: string
  items: Service[]
}

export interface Share {
  type: 'SMB' | 'NFS'
  name: string
  path: string
  access: string // "lesen", "lesen/schreiben", NFS client list …
  note?: string // valid users, guest …
}

export interface HiddenService {
  key: string
  name: string
}

export interface Snapshot {
  host: HostInfo
  system: SystemMetrics | null
  disks: Disk[]
  containers: Container[]
  units: Unit[]
  services: ServiceGroup[]
  hiddenServices: HiddenService[]
  shares: Share[]
  /** SMART verdict per disk (kernel name), for the storage card and the nav badge. */
  smart: { name: string; level: 'ok' | 'warning' | 'critical'; supported: boolean; standby?: boolean }[]
  sources: Record<'system' | 'disks' | 'podman' | 'systemd' | 'caddy' | 'shares' | 'smart', SourceStatus>
  readonly: boolean
  /** The last automatic internet check: a confirmed problem (measured twice) for the notification. */
  speed?: { alert?: 'slow' | 'down'; down?: number; expected?: number; detail?: string; at: number }
  /** Server backups, when set up: the last run and the last successful one. */
  backup?: {
    /** The server backup is set up (the fields below describe it). */
    server: boolean
    lastAt?: number
    lastStatus?: 'ok' | 'warning' | 'failed'
    lastMessage?: string
    lastOkAt?: number
    since: number
    /** Clients of the backup target that are overdue. */
    stale?: { name: string; days: number; never: boolean }[]
  }
  /** Unknown devices that joined the LAN after the first scan (Network → Devices). */
  devices?: { fresh: { key: string; ip: string; name?: string; vendor?: string; mac?: string }[] }
  /** Estimated power now (Hardware → Power): watts per component, the daily average and a month's cost. */
  power?: { total: number; cpu: number; gpu: number; disks: number; rest: number; cpuMeasured: boolean; gpuMeasured: boolean; dayKwh?: number; monthCost?: number }
}

export interface JournalEntry {
  ts: number // ms epoch
  unit: string
  priority: number
  message: string
  cursor?: string
}
