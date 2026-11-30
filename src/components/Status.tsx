import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import type { Health, Unit } from '~/shared/types'

export type Tone = 'ok' | 'warn' | 'bad' | 'idle'

export function Dot({ tone, label }: { tone: Tone; label?: string }) {
  return label ? <span className={`dot ${tone === 'idle' ? '' : tone}`} role="img" aria-label={label} /> : <span className={`dot ${tone === 'idle' ? '' : tone}`} />
}

export function Pill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={`pill ${tone}`}>
      <Dot tone={tone} />
      {children}
    </span>
  )
}

export function healthTone(h: Health): Tone {
  return h === 'unknown' ? 'idle' : h
}

export function unitTone(u: Pick<Unit, 'active' | 'sub'>): Tone {
  if (u.active === 'failed') return 'bad'
  if (u.active === 'activating' || u.active === 'deactivating' || u.active === 'reloading') return 'warn'
  if (u.active === 'active') return u.sub === 'waiting' ? 'idle' : 'ok'
  return 'idle'
}

/** The state of a unit in words (systemd's own terms stay in the tooltip and the journal). */
export function unitState(u: Pick<Unit, 'active' | 'sub'>): string {
  if (u.active === 'active') {
    if (u.sub === 'running') return msg(m.state_running)
    if (u.sub === 'waiting') return msg(m.state_waiting)
    if (u.sub === 'exited') return msg(m.state_exited)
    if (u.sub === 'listening') return msg(m.state_listening)
    return msg(m.state_active)
  }
  if (u.active === 'failed') return msg(m.state_failed)
  if (u.active === 'inactive') return msg(m.state_inactive)
  if (u.active === 'activating') return msg(m.state_activating)
  if (u.active === 'deactivating') return msg(m.state_deactivating)
  if (u.active === 'reloading') return msg(m.state_reloading)
  return u.active
}

/** Status pill for a container: health from the Podman healthcheck beats "running". */
export function containerState(c: { state: string; status: string; health?: 'healthy' | 'unhealthy' | 'starting' }): { tone: Tone; label: string } {
  if (c.state !== 'running') return { tone: c.state === 'exited' && /Exited \((?!0\))/.test(c.status) ? 'bad' : 'idle', label: c.state === 'exited' ? msg(m.shares_services_stopped) : c.state }
  if (c.health === 'unhealthy') return { tone: 'bad', label: msg(m.state_unhealthy) }
  if (c.health === 'starting') return { tone: 'warn', label: msg(m.shell_container_starting) }
  return { tone: 'ok', label: c.health === 'healthy' ? msg(m.state_healthy) : msg(m.state_running) }
}
