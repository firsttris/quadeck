// The part of the snapshot that changes all the time (CPU and memory per container, memory per unit,
// the space and temperature of disks, the power). The hub sends it as a small "stats" event; a full "state" goes out only when
// anything else changed.

import type { Snapshot } from './types'

export interface LiveStats {
  containers: { id: string; status: string; cpu?: number; memUsage?: number; cpuHistory: number[] }[]
  /** Units with a memory value; every other unit has none. */
  units: { name: string; memory: number }[]
  disks: Snapshot['disks']
  power?: Snapshot['power']
}

export function liveStats(s: Snapshot): LiveStats {
  return {
    containers: s.containers.map((c) => ({ id: c.id, status: c.status, cpu: c.cpu, memUsage: c.memUsage, cpuHistory: c.cpuHistory })),
    units: s.units.flatMap((u) => (u.memory === undefined ? [] : [{ name: u.name, memory: u.memory }])),
    disks: s.disks,
    ...(s.power ? { power: s.power } : {}),
  }
}

/** Everything else, to compare: live metrics, uptime and "last updated" times left out. */
export function structureKey(s: Snapshot): string {
  return JSON.stringify({
    ...s,
    system: null,
    host: { ...s.host, uptimeSec: 0 },
    sources: Object.fromEntries(Object.entries(s.sources).map(([k, v]) => [k, { ...v, updatedAt: 0 }])),
    containers: s.containers.map(({ cpu: _c, memUsage: _m, cpuHistory: _h, status: _s, ...c }) => c), // status: "Up 3 minutes", next to state and health

    units: s.units.map(({ memory: _m, ...u }) => u),
    disks: s.disks.map((d) => d.mount),
    power: !!s.power,
  })
}

/** Puts the stats into a snapshot (browser side). Containers and units not in it stay as they are. */
export function applyStats<S extends Pick<Snapshot, 'containers' | 'units' | 'disks' | 'power'>>(s: S, stats: LiveStats): S {
  const byId = new Map(stats.containers.map((c) => [c.id, c]))
  const mem = new Map(stats.units.map((u) => [u.name, u.memory]))
  return {
    ...s,
    disks: stats.disks,
    ...(stats.power ? { power: stats.power } : {}),
    containers: s.containers.map((c) => {
      const x = byId.get(c.id)
      return x ? { ...c, status: x.status, cpu: x.cpu, memUsage: x.memUsage, cpuHistory: x.cpuHistory } : c
    }),
    units: s.units.map((u) => (mem.get(u.name) === u.memory ? u : { ...u, memory: mem.get(u.name) })),
  }
}
