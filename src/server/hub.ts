// The hub runs all collectors on their own intervals, merges the result into
// one Snapshot and pushes changes to SSE subscribers.

import { readFileSync } from 'node:fs'
import { hostname, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { asc } from 'drizzle-orm'
import { m } from '~/paraglide/messages'
import { backupActive, staleClients } from '~/shared/backup'
import type { FsTrend } from '~/shared/disk-usage'
import { dailyAverage } from '~/shared/energy'
import { msg } from '~/shared/i18n'
import { type LiveStats, liveStats, structureKey } from '~/shared/live-stats'
import type { QuadletFile } from '~/shared/quadlets'
import { assessSmart } from '~/shared/smart'
import { smartSamples } from '~/shared/smart-metrics'
import type { Container, Disk, GpuMetrics, HiddenService, Share, Snapshot, SystemMetrics, Unit } from '~/shared/types'
import { withHealthchecks, withQuadletFiles } from '~/shared/units'
import { pruneSessions } from './auth'
import { collectDisks, diskRole, withSmartTemp } from './collectors/disks'
import { GpuCollector } from './collectors/gpu'
import { PodmanCollector } from './collectors/podman'
import { collectShares, sharesSummary } from './collectors/shares'
import { readHostInfo, SystemCollector } from './collectors/system'
import { systemdVersion, UnitCollector } from './collectors/systemd'
import { config } from './config'
import { seedUsageHistory, UsageRecorder } from './container-usage'
import { db, schema } from './db'
import { freshDevices, markSwept, recordScan, sweepDue } from './devices'
import { FsHistory, fsTrends, seedFsHistory } from './disk-history'
import { EnergyMeter, energyHours, energySettings, seedEnergyHistory } from './energy'
import { faviconFor, faviconKnown } from './favicon'
import { HealthChecker } from './health'
import { iconIndex } from './icons'
import { bilingual, localize, outsideRequest } from './lang'
import { demoSystemSample, metricRows, pruneHistory, SAMPLE_EVERY_MS, seedFixtureHistory, seedSmartHistory, smartBaselines } from './metrics'
import { notifier } from './notify'
import { privileged } from './privileged'
import type { UnitAction } from './privileged/actions'
import { assertUnitName } from './privileged/actions'
import { CaddyProvider, candidatesFromCaddyfile, candidatesFromConfig } from './providers/caddy'
import type { ServiceCandidate } from './providers/types'
import { goneContainers, localHostSet, mergeServices, rememberContainers } from './registry'
import { seedSpeedHistory, speedCheck, speedTick } from './speedtest'
import { pruneTerminals } from './terminal/web'
import { pruneUnlockTokens } from './unlock-sessions'

type Source = keyof Snapshot['sources']
export type HubEvent = { type: 'system'; data: SystemMetrics } | { type: 'state'; data: Snapshot } | { type: 'stats'; data: LiveStats }

export class ActionError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

interface Fixtures {
  containers?: Container[]
  units?: Unit[]
  disks?: Disk[]
  caddy?: unknown
  gpus?: GpuMetrics[]
}

export class Hub {
  private systemCollector = new SystemCollector()
  private gpuCollector = new GpuCollector()
  private gpus: GpuMetrics[] = []
  private priv = privileged()
  private podman = new PodmanCollector((path) => this.priv.podmanGet(path), this.priv.kind === 'local' ? config().podmanSocket : undefined)
  private caddy = new CaddyProvider(config().caddyAdmin, config().caddyfile)
  private health = new HealthChecker()
  private fixtures?: Fixtures

  private host = readHostInfo()
  private system: SystemMetrics | null = null
  private disks: Disk[] = []
  private containers: Container[] = []
  private units: Unit[] = []
  private candidates: ServiceCandidate[] = []
  /** Every container name/alias seen since the start, with its unit: tells deleted from stopped. */
  private seenContainers = new Map<string, string | undefined>()
  private sources: Snapshot['sources'] = {
    system: { ok: false },
    disks: { ok: false },
    podman: { ok: false },
    systemd: { ok: false },
    caddy: { ok: false },
    shares: { ok: false },
    smart: { ok: false },
  }
  private shares: Share[] = []
  private smart: Snapshot['smart'] = []
  /** Disk temperatures from SMART for disks without a kernel sensor (SATA without drivetemp). */
  private smartTemps = new Map<string, { tempC: number; at: number }>()
  private lastSmartSampleAt = 0
  private current?: Snapshot
  private lastStateJson = ''
  private lastStatsJson = ''
  private listeners = new Set<(e: HubEvent) => void>()
  private timers: ReturnType<typeof setInterval>[] = []
  private lastSampleAt = 0

  constructor() {
    const dir = config().fixturesDir
    if (dir) {
      const load = (f: string) => {
        try {
          return JSON.parse(readFileSync(join(dir, f), 'utf8'))
        } catch {
          return undefined
        }
      }
      const host = load('host.json') ?? {}
      // Fixture timestamps are relative to when they were generated.
      const delta = host.generatedAt ? Date.now() - host.generatedAt : 0
      const shift = (t?: number) => (t ? t + delta : t)
      const units = (load('units.json') as Unit[] | undefined)?.map((u) => ({
        ...u,
        since: shift(u.since),
        timer: u.timer && { ...u.timer, next: shift(u.timer.next), last: shift(u.timer.last) },
      }))
      this.fixtures = { containers: load('containers.json'), units, disks: load('disks.json'), caddy: load('caddy.json'), gpus: load('gpus.json') }
      delete host.generatedAt
      this.host = { ...this.host, ...host }
    }
  }

  async start() {
    // Each job runs at most once at a time (a hung socket must not pile up runs),
    // and a failing job never stops the others.
    const guarded = (fn: () => Promise<unknown>) => {
      let busy = false
      return async () => {
        if (busy) return
        busy = true
        try {
          await fn()
        } catch (e) {
          console.error('[quadeck]', e)
        } finally {
          busy = false
        }
      }
    }
    const every = (ms: number, fn: () => Promise<unknown>) => {
      const job = guarded(fn)
      this.timers.push(setInterval(job, ms))
      return job
    }
    every(2000, async () => {
      this.collectSystem()
      // nothing to send before the first sample worked (e.g. /proc unreadable)
      if (this.system) this.emit({ type: 'system', data: this.system })
    })
    const fast = every(5000, async () => {
      await Promise.allSettled([this.collectPodman(), this.collectSystemd()])
      this.publish()
    })
    // SMART reads every disk (seconds each): every 30 min, trends stored hourly.
    const smart = every(30 * 60_000, async () => {
      await this.collectSmart()
      this.publish()
    })
    setTimeout(() => void smart(), 5_000)
    const slow = every(30_000, async () => {
      await Promise.allSettled([this.collectDisks(), this.collectCaddy(), this.collectShares()])
      this.publish()
    })
    const health = every(60_000, async () => {
      await this.health.checkAll(this.healthTargets())
      if (!this.fixtures) this.host = { ...this.host, uptimeSec: readHostInfo().uptimeSec }
      this.publish()
    })
    const gpu = every(5000, async () => this.collectGpus())
    every(3600_000, async () => {
      pruneHistory(db())
      // expired logins: their rows, unlock tokens and terminal entries
      const live = pruneSessions()
      pruneUnlockTokens(live)
      pruneTerminals(live)
    })
    const updates = every(15 * 60_000, () => notifier().checkUpdates(this.host.hostname, this.priv))
    // Automatic speed test (Network → Speed test), when switched on.
    every(60_000, async () => {
      const n = notifier().settings()
      if (await speedTick({ demo: !!this.fixtures, rule: { enabled: !!n.rules.internet, speedMode: n.speedMode, speedPercent: n.speedPercent, speedMbit: n.speedMbit } })) this.publish()
    })
    // Backups: the last run, for the notification rule (reads files, no restic).
    const backup = every(5 * 60_000, async () => {
      await this.collectBackup()
      this.publish()
    })
    setTimeout(() => void backup(), 10_000)
    // Devices in the LAN: the neighbour table every 5 min, a ping sweep when due (Network → Devices).
    const devices = every(60_000, async () => {
      if (await this.collectDevices()) this.publish()
    })
    setTimeout(() => void devices(), 20_000)
    // Power: RAPL, GPU and disk states every 30 s, Wh per hour (Hardware → Power).
    const power = every(30_000, async () => {
      if (await this.collectPower()) this.publish()
    })
    setTimeout(() => void power(), 3_000)
    setTimeout(() => void updates(), 60_000)
    if (this.fixtures) {
      seedFixtureHistory(db())
      seedSpeedHistory()
      seedEnergyHistory(db())
      seedUsageHistory(db(), this.fixtures.containers ?? [])
      seedFsHistory(db(), this.fixtures.disks ?? [])
    }
    // First round right away (timers are already registered, so a failure here
    // does not leave the hub dead).
    await gpu()
    this.collectSystem()
    await Promise.allSettled([fast(), slow(), this.collectVersions()])
    void health()
  }

  stop() {
    this.usage.flush()
    for (const t of this.timers) clearInterval(t)
    this.timers = []
  }

  private ok(src: Source) {
    this.sources[src] = { ok: true, updatedAt: Date.now() }
  }

  private fail(src: Source, e: unknown) {
    const error = (e as Error).message ?? String(e)
    if (this.sources[src].error !== error) console.warn(`[quadeck] ${src}: ${localize(error ?? '', 'en')}`)
    this.sources[src] = { ok: false, error, updatedAt: Date.now() }
  }

  private collectSystem() {
    try {
      const p = this.energy.now
      this.system = {
        ...(this.fixtures ? demoSystemSample() : this.systemCollector.sample()),
        gpus: this.gpus.length ? this.gpus : undefined,
        ...(p && Date.now() - p.at < 120_000 ? { powerW: p.total } : {}),
      }
      this.ok('system')
      if (Date.now() - this.lastSampleAt >= SAMPLE_EVERY_MS && this.system.memTotal) {
        this.lastSampleAt = Date.now()
        const rows = metricRows(this.system)
        if (rows.length) db().insert(schema.metricSamples).values(rows).run()
      }
    } catch (e) {
      this.fail('system', e)
    }
  }

  private async collectGpus() {
    try {
      if (this.fixtures) {
        // Demo: a little movement around the fixture values.
        this.gpus = (this.fixtures.gpus ?? []).map((g) => ({ ...g, util: g.util !== undefined ? Math.min(1, Math.max(0, g.util + (Math.random() - 0.5) * 0.1)) : undefined }))
      } else this.gpus = await this.gpuCollector.collect()
    } catch (e) {
      console.warn('[quadeck] gpu:', localize((e as Error).message, 'en'))
      this.gpus = []
    }
  }

  private async collectPodman() {
    try {
      this.containers = this.fixtures ? (this.fixtures.containers ?? []) : await this.podman.collect()
      this.ok('podman')
      rememberContainers(this.seenContainers, this.containers)
      this.usage.record(this.containers)
    } catch (e) {
      this.fail('podman', e)
    }
  }

  private async collectSystemd() {
    try {
      const units = this.fixtures ? (this.fixtures.units ?? []) : await this.unitCollector.collect()
      this.units = withQuadletFiles(units, await this.quadletFiles())
      this.ok('systemd')
    } catch (e) {
      this.fail('systemd', e)
    }
  }

  private async collectDisks() {
    try {
      this.disks = this.fixtures?.disks?.map((d) => ({ ...d, role: diskRole(d.mount), disks: d.disks ?? [d.dev] })) ?? (await collectDisks())
      this.ok('disks')
      this.fsHistory.record(this.disks)
      // the 30-day trend changes slowly: once an hour is plenty
      if (Date.now() - this.fsTrendsAt > 3600_000) {
        this.fsTrends = fsTrends(db(), this.disks)
        this.fsTrendsAt = Date.now()
      }
    } catch (e) {
      this.fail('disks', e)
    }
  }

  /** From the helper (same source as the shares page); the files directly if it is not reachable. */
  async collectShares() {
    try {
      try {
        this.shares = sharesSummary(await this.priv.sharesState())
      } catch (e) {
        if (this.fixtures) throw e
        this.shares = collectShares({ smbConf: config().smbConf, exports: config().exports, exportsDir: config().exportsDir })
      }
      this.ok('shares')
    } catch (e) {
      this.fail('shares', e)
    }
  }

  /** SMART verdicts for the overview; hourly trend samples into the metric history. */
  async collectSmart(refresh = false) {
    try {
      const report = await this.priv.smartReport(refresh)
      if (this.fixtures)
        seedSmartHistory(
          db(),
          report.disks.map((d) => ({ id: d.id, samples: smartSamples(d) })),
        )
      if (Date.now() - this.lastSmartSampleAt >= 55 * 60_000) {
        const rows = report.disks.flatMap((d) => smartSamples(d).map((r) => ({ ts: report.checkedAt, metric: `smart:${d.id}:${r.key}`, value: r.value })))
        if (rows.length) db().insert(schema.metricSamples).values(rows).run()
        this.lastSmartSampleAt = Date.now()
      }
      // CRC counters are judged by their growth, so against the history (written above first).
      const base = smartBaselines(
        db(),
        report.disks.map((d) => d.id),
      )
      for (const d of report.disks) if (d.temperature !== undefined) this.smartTemps.set(d.name, { tempC: d.temperature, at: report.checkedAt })
      this.smart = report.disks.map((d) => ({ name: d.name, level: assessSmart(d, base[d.id]).level, supported: d.supported, standby: d.standby }))
      if (report.installed) this.ok('smart')
      else this.sources.smart = { ok: false, updatedAt: Date.now() } // not an error: see the disks page
    } catch (e) {
      this.fail('smart', e)
    }
  }

  private backup: Snapshot['backup']

  readonly energy = new EnergyMeter()
  private unitCollector = new UnitCollector()
  /** The Quadlet directory, read again every 30 s or right after a change through Quadeck. */
  private quadletCache?: { at: number; files: QuadletFile[] }
  private async quadletFiles(): Promise<QuadletFile[]> {
    if (this.quadletCache && Date.now() - this.quadletCache.at < 30_000) return this.quadletCache.files
    // without a readable Quadlet directory the units list is still right, only without unloaded Quadlets
    const files = await privileged()
      .quadlets()
      .catch(() => this.quadletCache?.files ?? [])
    this.quadletCache = { at: Date.now(), files }
    return files
  }
  /** CPU and RAM per container in 5-minute buckets (Units → Usage). */
  readonly usage = new UsageRecorder(db)
  readonly fsHistory = new FsHistory(db)
  private fsTrends = new Map<string, FsTrend>()
  private fsTrendsAt = 0
  private power: Snapshot['power']
  private energyAvg = { at: 0, kwh: undefined as number | undefined }

  /** One power sample from the helper; false when it could not be read. */
  async collectPower(now = Date.now()): Promise<boolean> {
    try {
      const sample = await this.priv.powerSample()
      const p = this.energy.tick(sample, { load: this.system?.cpu ?? 0, gpus: this.gpus })
      if (now - this.energyAvg.at > 10 * 60_000) this.energyAvg = { at: now, kwh: dailyAverage(energyHours(db(), now - 30 * 86_400_000, now), now) }
      const price = energySettings().price
      this.power = {
        total: p.total,
        cpu: p.cpu,
        gpu: p.gpu,
        disks: p.disks,
        rest: p.rest,
        cpuMeasured: p.cpuMeasured,
        gpuMeasured: p.gpuMeasured,
        ...(this.energyAvg.kwh !== undefined ? { dayKwh: this.energyAvg.kwh, monthCost: this.energyAvg.kwh * 30.4 * price } : {}),
      }
      return true
    } catch {
      return false // helper not reachable: next round
    }
  }

  private devicesReadAt = 0
  /** Passive every 5 min, active when the sweep interval is up; true when something was read. */
  async collectDevices(now = Date.now()): Promise<boolean> {
    const active = sweepDue(now)
    if (!active && now - this.devicesReadAt < 5 * 60_000 - 1000) return false
    this.devicesReadAt = now
    try {
      if (active) markSwept(now)
      recordScan(await this.priv.scanDevices(active), now)
      return true
    } catch {
      return false // helper not reachable: next round
    }
  }

  /** "Scan now" on the page. */
  async scanDevicesNow() {
    markSwept()
    recordScan(await this.priv.scanDevices(true))
    this.devicesReadAt = Date.now()
    this.publish()
  }

  async collectBackup() {
    try {
      const [st, target] = await Promise.all([this.priv.backupState(), this.priv.targetState()])
      const stale = target.config ? staleClients(target.clients) : []
      // Only the target set up (no folders yet): nothing runs, nothing to warn about.
      const server = !!st.plan && backupActive(st.plan)
      if (!server && !stale.length) {
        // checked and not set up (undefined means: not checked yet)
        this.backup = { server: false, since: Date.now(), stale: [] }
        return
      }
      const backups = st.runs.filter((r) => r.kind === 'backup')
      const last = backups[0]
      // Without any run yet, the clock starts when the plan was first seen.
      const since = (this.backup?.server && this.backup.since) || Date.now()
      this.backup = server
        ? { server: true, since, lastAt: last?.endedAt, lastStatus: last?.status, lastMessage: last?.message, lastOkAt: backups.find((r) => r.status !== 'failed')?.endedAt, stale }
        : { server: false, since, stale }
    } catch {
      // helper not reachable: keep the last state
    }
  }

  /** After a change on the mounts page. */
  async refreshDisks() {
    await this.collectDisks()
    this.publish()
  }

  /** After a change on the reverse-proxy page: new domains become tiles. */
  async refreshCaddy() {
    await this.collectCaddy()
    await this.refreshServices()
  }

  /** After a change on the shares page. */
  async refreshShares() {
    await this.collectShares()
    this.publish()
  }

  private async collectCaddy() {
    try {
      if (this.fixtures) {
        // Demo: the editable Caddyfile of the reverse-proxy page, else the static config.
        const content = (await privileged().caddyState()).content
        this.candidates = content !== undefined ? candidatesFromCaddyfile(content) : this.fixtures.caddy ? candidatesFromConfig(this.fixtures.caddy as never) : []
      } else {
        this.candidates = await this.caddy.discover()
      }
      this.ok('caddy')
    } catch (e) {
      this.fail('caddy', e)
    }
  }

  private async collectVersions() {
    if (this.fixtures) return
    const [sd, pm] = await Promise.allSettled([systemdVersion(), this.podman.version()])
    this.host = {
      ...this.host,
      systemdVersion: sd.status === 'fulfilled' ? sd.value : undefined,
      podmanVersion: pm.status === 'fulfilled' ? pm.value : undefined,
    }
  }

  private build(): Snapshot {
    const localNames = [hostname(), ...Object.values(networkInterfaces()).flatMap((l) => (l ?? []).map((i) => i.address))]
    const d = db()
    const hiddenServices: HiddenService[] = []
    const unknownFavicons: { key: string; url: string }[] = []
    const services = mergeServices({
      onHidden: (s) => hiddenServices.push(s),
      candidates: this.candidates,
      containers: this.containers,
      manual: d.select().from(schema.manualServices).all(),
      overrides: d.select().from(schema.serviceOverrides).all(),
      groupOrder: d
        .select()
        .from(schema.groups)
        .orderBy(asc(schema.groups.order))
        .all()
        .map((g) => g.name),
      httpHealth: this.health.results,
      iconIndex: iconIndex(),
      hasFavicon: (key, url) => {
        const known = faviconKnown(key, url)
        if (known === undefined) unknownFavicons.push({ key, url })
        return known === true
      },
      localHosts: localHostSet(localNames),
      // Only with a fresh container list: without one every container would count as gone.
      goneContainers: this.sources.podman.ok ? goneContainers(this.seenContainers, this.containers, new Set(this.units.map((u) => u.name))) : undefined,
    })
    this.fetchFavicons(unknownFavicons)
    return {
      host: this.host,
      system: this.system,
      disks: this.disks.map((d) => ({ ...withSmartTemp(d, this.smartTemps.get(d.dev)), trend: this.fsTrends.get(d.mount) })),
      containers: this.containers,
      units: withHealthchecks(this.units, this.containers),
      services,
      hiddenServices,
      shares: this.shares,
      smart: this.smart,
      sources: this.sources,
      readonly: config().readonly,
      speed: speedSnapshot(),
      ...(this.backup ? { backup: this.backup } : {}),
      devices: { fresh: freshDevices() },
      ...(this.power ? { power: this.power } : {}),
    }
  }

  /**
   * Looks for favicons nobody has looked for yet, in the background: until one is found the tile
   * shows its glyph, and a found one comes with the next snapshot (a miss is not asked for again
   * until it expires, so this does not loop).
   */
  private fetchFavicons(wanted: { key: string; url: string }[]) {
    for (const { key, url } of wanted)
      faviconFor(key, url)
        .then((f) => {
          if (f) this.publish()
        })
        .catch(() => {})
  }

  /** Rebuilds the snapshot and notifies subscribers if anything besides live metrics changed. */
  publish() {
    const snap = this.build()
    this.current = snap
    notifier()
      .evaluate(snap)
      .catch((e) => console.warn('[quadeck] notification:', localize((e as Error).message, 'en')))
    // CPU/RAM per container and unit change on every tick: those go out as a small "stats"
    // event; the whole snapshot only when something else changed.
    const key = structureKey(snap)
    const stats = liveStats(snap)
    const statsJson = JSON.stringify(stats)
    if (key !== this.lastStateJson) this.emit({ type: 'state', data: snap })
    else if (statsJson !== this.lastStatsJson) this.emit({ type: 'stats', data: stats })
    this.lastStateJson = key
    this.lastStatsJson = statsJson
  }

  snapshot(): Snapshot {
    if (!this.current) this.current = this.build()
    return { ...this.current, system: this.system, host: this.host }
  }

  subscribe(fn: (e: HubEvent) => void) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit(e: HubEvent) {
    for (const l of this.listeners) {
      try {
        l(e)
      } catch {
        // a broken subscriber must not stop the others
      }
    }
  }

  private healthTargets() {
    return this.snapshot().services.flatMap((g) => g.items.map((s) => ({ url: s.url, probe: s.probe })))
  }

  /** Re-reads manual links/overrides from the DB and pushes the result. */
  async refreshServices() {
    this.publish()
    if (this.healthTargets().some((t) => !this.health.results.has(t.url))) {
      await this.health.checkAll(this.healthTargets())
      this.publish()
    }
  }

  // ---------- actions ----------

  assertWritable() {
    if (config().readonly) throw new ActionError(403, msg(m.hub_error_readonly))
  }

  /** token: the session's unlock token (see /api/unlock). */
  async unitAction(action: UnitAction, name: string, token: string | undefined) {
    this.assertWritable()
    await this.priv.check(token) // locked → 423 before anything else
    try {
      assertUnitName(name)
    } catch (e) {
      throw new ActionError(400, (e as Error).message)
    }
    // Only units we actually know about (fixed action list, no arbitrary targets).
    if (!this.units.some((u) => u.name === name) && !this.containers.some((c) => c.unit === name)) throw new ActionError(404, msg(m.hub_error_unknownUnit, { unit: name }))
    if (this.fixtures) {
      await this.priv.check(token)
      // Demo: starting a Quadlet systemd had unloaded loads it again.
      const unloaded = this.units.find((u) => u.name === name && u.load === 'unloaded')
      if (unloaded && action !== 'stop') this.fixtures.units = [...(this.fixtures.units ?? []), { ...unloaded, load: 'loaded' }]
      this.fixtures.units = (this.fixtures.units ?? []).map((u) =>
        u.name === name ? { ...u, active: action === 'stop' ? 'inactive' : 'active', sub: action === 'stop' ? 'dead' : 'running', result: 'success', since: Date.now() } : u,
      )
      // …and stopping one nothing wants (no start at boot) unloads it; its file keeps the row.
      const files = await this.quadletFiles()
      const gone = (u: Unit) => action === 'stop' && u.name === name && u.quadlet && !u.quadlet.boot && files.some((f) => f.unit === name)
      this.fixtures.units = this.fixtures.units.filter((u) => !gone(u))
    } else {
      await this.priv.unit(token, action, name)
    }
    this.unitCollector.invalidate(name)
    await this.collectSystemd()
    await this.collectPodman()
    this.publish()
  }

  /** After a Quadlet was deleted: its tile and its row go now, not with the next 5 s tick. */
  async quadletDeleted(unit: string) {
    this.quadletCache = undefined
    if (this.fixtures) {
      // Demo: what systemd and Podman would report once the file is gone.
      this.fixtures.units = (this.fixtures.units ?? []).filter((u) => u.name !== unit)
      this.fixtures.containers = (this.fixtures.containers ?? []).filter((c) => c.unit !== unit)
    }
    await Promise.allSettled([this.collectPodman(), this.collectSystemd()])
    this.publish()
  }

  /** After systemctl enable/disable: the unit file state is read again now, so the autostart switch does not jump back. */
  async unitEnabledChanged(unit: string, enabled: boolean) {
    if (this.fixtures) this.fixtures.units = (this.fixtures.units ?? []).map((u) => (u.name === unit ? { ...u, unitFileState: enabled ? 'enabled' : 'disabled' } : u))
    else this.unitCollector.invalidate(unit)
    await this.collectSystemd()
    this.publish()
  }

  /** After a Quadlet file was written: a new file gets its row now, not after the next directory read. */
  async quadletsChanged() {
    this.quadletCache = undefined
    await this.collectSystemd()
    this.publish()
  }

  /** After start at boot changed in a Quadlet file: the unit's WantedBy= is not in the ListUnits row, so it is read again now. */
  async quadletBootChanged(unit: string, boot: boolean) {
    this.quadletCache = undefined
    if (this.fixtures) {
      // Demo: what systemd does after the daemon-reload. A unit nothing wants any more and that is
      // not running is unloaded; one a target wants again is loaded.
      const units = this.fixtures.units ?? []
      const known = units.find((u) => u.name === unit)
      const listed = this.units.find((u) => u.name === unit)
      if (!boot && known && known.active !== 'active') this.fixtures.units = units.filter((u) => u.name !== unit)
      else if (boot && !known && listed) this.fixtures.units = [...units, { ...listed, load: 'loaded', quadlet: listed.quadlet && { ...listed.quadlet, boot } }]
      else this.fixtures.units = units.map((u) => (u.name === unit && u.quadlet ? { ...u, quadlet: { ...u.quadlet, boot } } : u))
    } else this.unitCollector.invalidate(unit)
    await this.collectSystemd()
    this.publish()
  }

  /**
   * Containers with a Quadlet unit are always controlled through systemd —
   * never past it — so systemd does not restart a container one meant to stop
   * and --rm containers do not vanish. Only containers without unit go to the
   * Podman API.
   */
  async containerAction(action: UnitAction, name: string, token: string | undefined): Promise<'systemd' | 'podman'> {
    this.assertWritable()
    await this.priv.check(token)
    const c = this.containers.find((x) => x.name === name)
    if (!c) throw new ActionError(404, msg(m.hub_error_unknownContainer, { container: name }))
    if (c.unit) {
      await this.unitAction(action, c.unit, token)
      return 'systemd'
    }
    if (this.fixtures) {
      await this.priv.check(token)
      this.fixtures.containers = (this.fixtures.containers ?? []).map((x) => (x.name === name ? { ...x, state: action === 'stop' ? 'exited' : 'running' } : x))
    } else {
      await this.priv.podmanContainer(token, c.id, action)
    }
    await this.collectPodman()
    this.publish()
    return 'podman'
  }
}

const g = globalThis as unknown as { __quadeckHub?: Hub; __quadeckHubStarted?: Promise<void> }

/** The process-wide hub, started on first use. */
export function hub(): Hub {
  if (!g.__quadeckHub) {
    // Collectors run for every viewer: their messages stay language-neutral (see src/shared/i18n.ts).
    outsideRequest(() => {
      g.__quadeckHub = bilingual(new Hub())
      g.__quadeckHubStarted = g.__quadeckHub.start()
    })
  }
  return g.__quadeckHub!
}

export async function hubReady(): Promise<Hub> {
  const h = hub()
  await g.__quadeckHubStarted
  return h
}

/** The confirmed speed problem (if any) for the snapshot and the notification rule. */
function speedSnapshot(): Snapshot['speed'] {
  const c = speedCheck()
  return c ? { at: c.at, alert: c.alert, down: c.down, expected: c.expected, detail: c.detail } : undefined
}
