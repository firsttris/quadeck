// Where the hub gets its data from and what it acts on: the running system (LiveSource) or the
// built-in demo data (DemoSource in hub-demo.ts). The hub itself does not know which.

import type { QuadletFile } from '~/shared/quadlets'
import type { SmartReport } from '~/shared/smart'
import type { Container, Disk, GpuMetrics, Snapshot, SystemMetrics, Unit } from '~/shared/types'
import { collectDisks } from './collectors/disks'
import { GpuCollector } from './collectors/gpu'
import { asRootless, PodmanCollector } from './collectors/podman'
import { readHostInfo, SystemCollector } from './collectors/system'
import { systemdVersion, UnitCollector } from './collectors/systemd'
import { config } from './config'
import { localize } from './lang'
import type { Privileged, UnitAction } from './privileged/actions'
import { CaddyProvider } from './providers/caddy'
import type { ServiceCandidate } from './providers/types'

export type Host = Snapshot['host']

/** What the hub knows about a unit, for the demo to act like systemd. */
export interface UnitContext {
  listed: Unit | undefined
  quadlets: () => Promise<QuadletFile[]>
}

export interface HubSource {
  readonly demo: boolean
  host(): Host
  /** What changes about the host while it runs (uptime), read again every minute. */
  hostNow(): Partial<Host>
  versions(): Promise<Partial<Host>>
  system(): SystemMetrics
  gpus(): Promise<GpuMetrics[]>
  containers(): Promise<Container[]>
  units(): Promise<Unit[]>
  disks(): Promise<Disk[]>
  /** Services behind the reverse proxy. */
  proxied(): Promise<ServiceCandidate[]>
  /** History the first start fills in, and with the first SMART report (demo). */
  seed(): void
  seedSmart(report: SmartReport): void

  unitAction(token: string | undefined, action: UnitAction, name: string, context: UnitContext): Promise<void>
  containerAction(token: string | undefined, action: UnitAction, c: Container): Promise<void>
  /** Something about this unit changed: do not answer from a cache. */
  unitChanged(name: string): void
  /** Told what a change to the files means for units and containers, which the system finds out by itself. */
  quadletDeleted(unit: string): void
  unitEnabled(unit: string, enabled: boolean): void
  quadletBoot(unit: string, boot: boolean, listed: Unit | undefined): void
}

const KEEP_ROOTLESS_MS = 5 * 60_000

export class LiveSource implements HubSource {
  readonly demo = false
  private systemCollector = new SystemCollector()
  private gpuCollector = new GpuCollector()
  private podman: PodmanCollector
  private rootless: { user: string; podman: PodmanCollector; error?: string; last?: { at: number; list: Container[] } }[]
  private unitCollector = new UnitCollector()
  private caddy = new CaddyProvider(config().caddyAdmin, config().caddyfile)

  constructor(private priv: Privileged) {
    this.podman = new PodmanCollector((path) => priv.podmanGet(path), priv.kind === 'local' ? config().podmanSocket : undefined)
    this.rootless = config().rootlessUsers.map((user) => ({ user, podman: new PodmanCollector((path) => priv.podmanGet(path, user)) }))
  }

  host() {
    return readHostInfo()
  }
  hostNow() {
    return { uptimeSec: readHostInfo().uptimeSec }
  }
  async versions() {
    const [sd, pm] = await Promise.allSettled([systemdVersion(), this.podman.version()])
    return { systemdVersion: sd.status === 'fulfilled' ? sd.value : undefined, podmanVersion: pm.status === 'fulfilled' ? pm.value : undefined }
  }
  system() {
    return this.systemCollector.sample()
  }
  gpus() {
    return this.gpuCollector.collect()
  }
  async containers() {
    const [system, ...users] = await Promise.all([this.podman.collect(), ...this.rootless.map((r) => this.ofUser(r))])
    return [...system, ...users.flat()]
  }
  /**
   * One user's containers; without them (not logged in, socket off) the others are still right.
   * The last list stays for a while, or a slow answer would look like every problem solved.
   */
  private async ofUser(r: (typeof this.rootless)[number]) {
    try {
      const list = await r.podman.collect()
      r.error = undefined
      r.last = { at: Date.now(), list: list.map((c) => asRootless(c, r.user)) }
      return r.last.list
    } catch (e) {
      const error = localize((e as Error).message, 'en')
      if (error !== r.error) console.warn(`[quadeck] rootless Podman of ${r.user}: ${error}`)
      r.error = error
      return r.last && Date.now() - r.last.at < KEEP_ROOTLESS_MS ? r.last.list : []
    }
  }
  units() {
    return this.unitCollector.collect()
  }
  disks() {
    return collectDisks()
  }
  proxied() {
    return this.caddy.discover()
  }
  seed() {}
  seedSmart() {}

  unitAction(token: string | undefined, action: UnitAction, name: string) {
    return this.priv.unit(token, action, name)
  }
  containerAction(token: string | undefined, action: UnitAction, c: Container) {
    return this.priv.podmanContainer(token, c.id, action, c.rootless)
  }
  unitChanged(name: string) {
    this.unitCollector.invalidate(name)
  }
  quadletDeleted() {}
  unitEnabled(unit: string) {
    this.unitCollector.invalidate(unit)
  }
  /** The unit's WantedBy= is not in the ListUnits row, so it is read again now. */
  quadletBoot(unit: string) {
    this.unitCollector.invalidate(unit)
  }
}
