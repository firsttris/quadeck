// Shared by the server collector and the UI alarm card.

import { m } from '~/paraglide/messages'
import { msg } from './i18n'
import type { Container, Unit } from './types'

/** Human-readable reason for a failed unit (shown on the alarm card). */
export function failureReason(u: Unit): string | undefined {
  if (u.active !== 'failed') return undefined
  switch (u.result) {
    case 'oom-kill':
      return u.memoryMax ? msg(m.units_failure_oomLimit, { limit: formatLimit(u.memoryMax) }) : msg(m.units_failure_oomKernel)
    case 'exit-code':
      return msg(m.units_failure_exitCode, { status: u.exitStatus ?? '?' })
    case 'signal':
      return msg(m.units_failure_signal, { detail: u.exitStatus ? ` (${u.exitStatus})` : '' })
    case 'core-dump':
      return msg(m.units_failure_coreDump)
    case 'timeout':
      return msg(m.units_failure_timeout)
    case 'watchdog':
      return msg(m.units_failure_watchdog)
    case 'start-limit-hit':
      return msg(m.units_failure_startLimit)
    case 'resources':
      return msg(m.units_failure_resources)
    default:
      return u.result ? msg(m.units_failure_result, { result: u.result }) : undefined
  }
}

function formatLimit(b: number) {
  const g = b / 1024 ** 3
  if (g >= 1 && Number.isInteger(g)) return `${g}G`
  const m = b / 1024 ** 2
  return Number.isInteger(m) ? `${m}M` : `${b}`
}

/**
 * systemd lists only the units it has loaded. A Quadlet unit nothing wants (no WantedBy= in the
 * file) and that is not running is unloaded again after a daemon-reload, so it would drop out of
 * the units list although its file is still there. Every Quadlet file keeps a row: units systemd
 * does not list are added as stopped, without start at boot (nothing wants them, or they would be
 * loaded). Starting one loads it again.
 */
export function withQuadletFiles(units: Unit[], files: { name: string; type: string; unit: string }[]): Unit[] {
  const listed = new Set(units.map((u) => u.name))
  const missing = files
    .filter((f) => !listed.has(f.unit))
    .map(
      (f): Unit => ({
        name: f.unit,
        description: f.name,
        load: 'unloaded',
        active: 'inactive',
        sub: 'dead',
        kind: 'quadlet',
        quadlet: { file: f.name, type: f.type, boot: false },
        unitFileState: 'generated',
      }),
    )
  return missing.length ? [...units, ...missing] : units
}

// Podman runs a container's HealthCmd through a transient systemd timer and service named
// <64-hex container id>-<16-hex random>, described as "[systemd-run] /usr/bin/podman healthcheck run <id>".
const HEALTHCHECK_NAME = /^([0-9a-f]{64})-[0-9a-f]{16}\.(?:service|timer)$/
const HEALTHCHECK_DESC = /\bpodman healthcheck run ([0-9a-f]{12,64})\b/

/** The ID of the container a Podman healthcheck unit checks, from its name or else its description. */
export function healthcheckContainerId(u: Pick<Unit, 'name' | 'description'>): string | undefined {
  return HEALTHCHECK_NAME.exec(u.name)?.[1] ?? HEALTHCHECK_DESC.exec(u.description)?.[1]
}

/** Healthcheck units learn the name of their container; ones whose container is gone keep their raw name. */
export function withHealthchecks(units: Unit[], containers: Container[]): Unit[] {
  if (!containers.length) return units
  return units.map((u) => {
    const id = healthcheckContainerId(u)
    const c = id ? containers.find((c) => c.id.startsWith(id)) : undefined
    return c ? { ...u, healthcheck: { container: c.name } } : u
  })
}

/** How a unit is named in the UI and in notifications: "plex (healthcheck)" for a Podman healthcheck, else its name. */
export const unitLabel = (u: Unit): string => (u.healthcheck ? msg(m.units_healthcheckName, { container: u.healthcheck.container }) : u.name)
