import { containerState } from '~/components/Status'
import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import type { Container, Unit } from '~/shared/types'
import { unitLabel } from '~/shared/units'

export const FILTER_KEYS = ['all', 'container', 'service', 'timer', 'failed'] as const
export type Filter = (typeof FILTER_KEYS)[number]

/** Filter chips with their labels in the current language. */
export const filters = (): [Filter, string][] => [
  ['all', msg(m.system_packages_filters_all)],
  ['container', msg(m.units_row_containers)],
  ['service', msg(m.units_row_services)],
  ['timer', msg(m.units_row_scheduled)],
]

/**
 * One row per service. A Quadlet unit carries its container (matched via the PODMAN_SYSTEMD_UNIT
 * label); a timer or socket that starts a listed service is part of that service's row (it is how
 * the service starts, not a thing of its own). Containers without a unit, and timers and sockets
 * whose service is not listed, get rows of their own.
 */
export interface Row {
  key: string
  unit?: Unit
  container?: Container
  timer?: Unit
  socket?: Unit
}

export function buildRows(units: Unit[], containers: Container[]): Row[] {
  const byUnit = new Map(containers.filter((c) => c.unit).map((c) => [c.unit!, c]))
  const names = new Set(units.map((u) => u.name))
  const timers = new Map(units.filter((u) => u.kind === 'timer' && u.timer?.unit && names.has(u.timer.unit) && u.timer.unit !== u.name).map((u) => [u.timer!.unit!, u]))
  const sockets = new Map(units.filter((u) => u.kind === 'socket' && u.socket?.triggers && names.has(u.socket.triggers) && u.socket.triggers !== u.name).map((u) => [u.socket!.triggers!, u]))
  const attached = new Set([...timers.values(), ...sockets.values()].map((u) => u.name))
  const rows: Row[] = units
    .filter((u) => !attached.has(u.name))
    .map((u) => {
      const r: Row = { key: u.name, unit: u }
      const c = byUnit.get(u.name)
      if (c) r.container = c
      if (timers.has(u.name)) r.timer = timers.get(u.name)
      if (sockets.has(u.name)) r.socket = sockets.get(u.name)
      return r
    })
  for (const c of containers) if (!c.unit || !names.has(c.unit)) rows.push({ key: `ct:${c.name}`, container: c })
  return rows
}

/** The timer or socket of a row that failed (they have no row of their own). */
export const failedStarter = (r: Row): Unit | undefined => [r.timer, r.socket].find((u) => u?.active === 'failed')

export const failed = (r: Row) => r.unit?.active === 'failed' || !!failedStarter(r) || (!r.unit && r.container && containerState(r.container).tone === 'bad')

/** Podman's part: containers and every unit a Quadlet file generates (networks, volumes, pods …). */
const podman = (r: Row) => !!r.container || !!r.unit?.quadlet

export function matches(r: Row, f: Filter) {
  if (f === 'all') return true
  if (f === 'failed') return !!failed(r)
  if (f === 'container') return podman(r)
  if (f === 'timer') return !!r.timer || r.unit?.kind === 'timer'
  return !podman(r) && r.unit?.kind !== 'timer' && r.unit?.kind !== 'socket'
}

/** What kind of service a row is, for the "Kind" column. */
export type RowKind = 'container' | 'network' | 'volume' | 'pod' | 'build' | 'image' | 'kube' | 'quadlet' | 'service' | 'oneshot' | 'timer' | 'socket'

export function rowKind(r: Row): RowKind {
  const u = r.unit
  if (!u || r.container) return 'container'
  if (u.quadlet) return (['container', 'network', 'volume', 'pod', 'build', 'image', 'kube'] as const).find((t) => t === u.quadlet!.type) ?? 'quadlet'
  if (u.kind === 'timer') return 'timer'
  if (u.kind === 'socket') return 'socket'
  return u.type === 'oneshot' ? 'oneshot' : 'service'
}

/** The address of a row's page: a ".service" unit by its short name, other units in full, a container without a unit by its name. */
export const rowSlug = (r: Row) => (r.unit ? r.unit.name.replace(/\.service$/, '') : r.container!.name)

/** The row a page address names (see rowSlug). */
export function findRow(rows: Row[], slug: string): Row | undefined {
  return rows.find((r) => r.unit?.name === slug) ?? rows.find((r) => r.unit?.name === `${slug}.service`) ?? rows.find((r) => !r.unit && r.container?.name === slug)
}

/** A short display name: without ".service"; a Podman healthcheck by its container ("plex (healthcheck)"). */
export const rowName = (r: Row) => (r.unit?.healthcheck ? unitLabel(r.unit) : r.unit ? r.unit.name.replace(/\.service$/, '') : r.container!.name)

/** Whether every word of the search is in the row: name, container, image, file or description. */
export function found(r: Row, query: string): boolean {
  const text = [rowName(r), r.unit?.name, r.unit?.description, r.unit?.quadlet?.file, r.container?.name, r.container?.image, r.timer?.name, r.socket?.name].filter(Boolean).join(' ').toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((w) => text.includes(w))
}

export type SortKey = 'name' | 'status' | 'cpu' | 'ram'
export interface Sort {
  key: SortKey
  desc: boolean
}
/** Usage starts with the largest, names and states with A. */
const startsDesc = (k: SortKey) => k === 'cpu' || k === 'ram'

/** What a click on a column heading does: sort by it, turn it round, back to the usual order. */
export function nextSort(current: Sort | undefined, key: SortKey): Sort | undefined {
  if (current?.key !== key) return { key, desc: startsDesc(key) }
  return current.desc === startsDesc(key) ? { key, desc: !current.desc } : undefined
}

export const rowMemory = (r: Row) => r.unit?.memory ?? r.container?.memUsage

/** Without a sort: problems first, then containers, then by name. Rows without a value come last either way. */
export function sortRows(rows: Row[], sort: Sort | undefined, status: (r: Row) => string): Row[] {
  const byName = (a: Row, b: Row) => rowName(a).localeCompare(rowName(b))
  if (!sort) return [...rows].sort((a, b) => Number(!!failed(b)) - Number(!!failed(a)) || Number(!!b.container) - Number(!!a.container) || byName(a, b))
  const dir = sort.desc ? -1 : 1
  if (sort.key === 'name') return [...rows].sort((a, b) => dir * byName(a, b))
  if (sort.key === 'status') return [...rows].sort((a, b) => dir * status(a).localeCompare(status(b)) || byName(a, b))
  const value = sort.key === 'cpu' ? (r: Row) => (r.container?.state === 'running' ? r.container.cpu : undefined) : rowMemory
  return [...rows].sort((a, b) => {
    const [x, y] = [value(a), value(b)]
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined) || byName(a, b)
    return dir * (x - y) || byName(a, b)
  })
}
