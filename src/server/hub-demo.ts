// The demo (QUADECK_FIXTURES): data from JSON files instead of the running system, with enough of
// systemd's and Podman's behaviour that starting, stopping and deleting look right.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SmartReport } from '~/shared/smart'
import { smartSamples } from '~/shared/smart-metrics'
import type { Container, Disk, GpuMetrics, Unit } from '~/shared/types'
import { diskRole } from './collectors/disks'
import { readHostInfo } from './collectors/system'
import { seedUsageHistory } from './container-usage'
import { db } from './db'
import { seedFsHistory } from './disk-history'
import { seedEnergyHistory } from './energy'
import type { Host, HubSource, UnitContext } from './hub-source'
import { demoSystemSample, seedFixtureHistory, seedSmartHistory } from './metrics'
import type { Privileged, UnitAction } from './privileged/actions'
import { candidatesFromCaddyfile, candidatesFromConfig } from './providers/caddy'
import { seedSpeedHistory } from './speedtest'

export class DemoSource implements HubSource {
  readonly demo = true
  private readonly hostInfo: Host
  private allContainers: Container[]
  private allUnits: Unit[]
  private readonly allDisks: Disk[]
  private readonly allGpus: GpuMetrics[]
  private readonly caddy: unknown

  constructor(
    dir: string,
    private priv: Privileged,
  ) {
    const load = <T>(f: string): T | undefined => {
      try {
        return JSON.parse(readFileSync(join(dir, f), 'utf8')) as T
      } catch {
        return undefined
      }
    }
    const { generatedAt, ...host } = load<Partial<Host> & { generatedAt?: number }>('host.json') ?? {}
    // Fixture timestamps are relative to when they were generated.
    const delta = generatedAt ? Date.now() - generatedAt : 0
    const shift = (t?: number) => (t ? t + delta : t)
    this.hostInfo = { ...readHostInfo(), ...host }
    this.allContainers = load('containers.json') ?? []
    this.allUnits = (load<Unit[]>('units.json') ?? []).map((u) => ({
      ...u,
      since: shift(u.since),
      timer: u.timer && { ...u.timer, next: shift(u.timer.next), last: shift(u.timer.last) },
    }))
    this.allDisks = (load<Disk[]>('disks.json') ?? []).map((d) => ({ ...d, role: diskRole(d.mount), disks: d.disks ?? [d.dev] }))
    this.allGpus = load('gpus.json') ?? []
    this.caddy = load('caddy.json')
  }

  host() {
    return this.hostInfo
  }
  hostNow() {
    return {}
  }
  async versions() {
    return {}
  }
  system() {
    return demoSystemSample()
  }
  /** A little movement around the fixture values. */
  async gpus() {
    return this.allGpus.map((g) => ({ ...g, util: g.util !== undefined ? Math.min(1, Math.max(0, g.util + (Math.random() - 0.5) * 0.1)) : undefined }))
  }
  async containers() {
    return this.allContainers
  }
  async units() {
    return this.allUnits
  }
  async disks() {
    return this.allDisks
  }
  /** The editable Caddyfile of the reverse-proxy page, else the static config. */
  async proxied() {
    const { content } = await this.priv.caddyState()
    return content !== undefined ? candidatesFromCaddyfile(content) : this.caddy ? candidatesFromConfig(this.caddy as never) : []
  }
  seed() {
    seedFixtureHistory(db())
    seedSpeedHistory()
    seedEnergyHistory(db())
    seedUsageHistory(db(), this.allContainers)
    seedFsHistory(db(), this.allDisks)
  }
  seedSmart(report: SmartReport) {
    seedSmartHistory(
      db(),
      report.disks.map((d) => ({ id: d.id, samples: smartSamples(d) })),
    )
  }

  async unitAction(token: string | undefined, action: UnitAction, name: string, { listed, quadlets }: UnitContext) {
    await this.priv.check(token)
    // Starting a Quadlet systemd had unloaded loads it again.
    if (listed?.load === 'unloaded' && action !== 'stop') this.allUnits = [...this.allUnits, { ...listed, load: 'loaded' }]
    this.allUnits = this.allUnits.map((u) =>
      u.name === name ? { ...u, active: action === 'stop' ? 'inactive' : 'active', sub: action === 'stop' ? 'dead' : 'running', result: 'success', since: Date.now() } : u,
    )
    // Stopping a Quadlet nothing wants (no start at boot) unloads it; its file keeps the row.
    const files = await quadlets()
    this.allUnits = this.allUnits.filter((u) => !(action === 'stop' && u.name === name && u.quadlet && !u.quadlet.boot && files.some((f) => f.unit === name)))
  }
  async containerAction(token: string | undefined, action: UnitAction, c: Container) {
    await this.priv.check(token)
    this.allContainers = this.allContainers.map((x) => (x.name === c.name ? { ...x, state: action === 'stop' ? 'exited' : 'running' } : x))
  }
  unitChanged() {}
  quadletDeleted(unit: string) {
    this.allUnits = this.allUnits.filter((u) => u.name !== unit)
    this.allContainers = this.allContainers.filter((c) => c.unit !== unit)
  }
  unitEnabled(unit: string, enabled: boolean) {
    this.allUnits = this.allUnits.map((u) => (u.name === unit ? { ...u, unitFileState: enabled ? 'enabled' : 'disabled' } : u))
  }
  /** After the daemon-reload a unit nothing wants any more and that is not running is unloaded; one a target wants again is loaded. */
  quadletBoot(unit: string, boot: boolean, listed: Unit | undefined) {
    const known = this.allUnits.find((u) => u.name === unit)
    if (!boot && known && known.active !== 'active') this.allUnits = this.allUnits.filter((u) => u.name !== unit)
    else if (boot && !known && listed) this.allUnits = [...this.allUnits, { ...listed, load: 'loaded', quadlet: listed.quadlet && { ...listed.quadlet, boot } }]
    else this.allUnits = this.allUnits.map((u) => (u.name === unit && u.quadlet ? { ...u, quadlet: { ...u.quadlet, boot } } : u))
  }
}
