import { useNavigate } from '@tanstack/react-router'
import { pickMsg } from '~/i18n'
import { relative } from '~/lib/format'
import { failedStarter, type Row, type RowKind, rowSlug } from '~/lib/unit-rows'
import { m } from '~/paraglide/messages'
import { describeCalendar } from '~/shared/timers'
import { failureReason } from '~/shared/units'
import { useActions } from './Actions'
import { Spinner, useBusy } from './Busy'
import { Glyph } from './Glyph'
import type { MenuItem } from './RowMenu'
import { containerState, type Tone, unitState, unitTone } from './Status'
import { useToast } from './Toast'
import { useGuardedApi } from './Unlock'

// The parts of a service shared by the list and the service page.

export const kindLabel = (k: RowKind) =>
  pickMsg(
    {
      container: m.units_kind_container,
      network: m.units_kind_network,
      volume: m.units_kind_volume,
      pod: m.units_kind_pod,
      build: m.units_kind_build,
      image: m.units_kind_image,
      kube: m.units_kind_kube,
      quadlet: m.units_kind_quadlet,
      service: m.units_kind_service,
      oneshot: m.units_kind_oneshot,
      timer: m.units_kind_timer,
      socket: m.units_kind_socket,
    },
    k,
  ) ?? k

export const kindGlyph = (k: RowKind) =>
  ({
    container: 'box',
    network: 'network',
    volume: 'disk',
    pod: 'layers',
    build: 'package',
    image: 'image',
    kube: 'layers',
    quadlet: 'box',
    service: 'settings',
    oneshot: 'play',
    timer: 'clock',
    socket: 'plug',
  })[k]

export function rowStatus(r: Row): { tone: Tone; label: string } {
  const u = r.unit
  const c = r.container
  // A running unit with a container shows the container's health.
  if (c && (!u || u.active === 'active')) {
    const s = containerState(c)
    if (u && c.state !== 'running') return { tone: unitTone(u), label: unitState(u) }
    return s
  }
  // A service that only runs from its timer is idle between runs, not off.
  if (u && r.timer && u.active === 'inactive') return { tone: 'idle', label: m.units_waiting() }
  return { tone: unitTone(u!), label: unitState(u!) }
}

/** The second line of a row: why it failed, where it listens, or what it is. */
export function rowDetail(r: Row) {
  const { unit: u, container: c } = r
  if (u) {
    const why = failureReason(u)
    if (why) return why
  }
  const starter = failedStarter(r)
  if (starter && u?.active !== 'failed') return `${starter.name}: ${failureReason(starter) ?? unitState(starter)}`
  if (c) return c.image
  if (u?.socket?.listen.length)
    return `${m.units_listens({ addrs: u.socket.listen.map((l) => l.replace(/ \((Stream|Datagram|SequentialPacket)\)$/, '')).join(', ') })}${u.socket.triggers ? ` → ${u.socket.triggers}` : ''}`
  if (u?.quadlet) return u.quadlet.file
  return u && u.description !== u.name ? u.description : ''
}

/** How the service starts: from its timer, a socket, at boot or by hand (switch for the boot). Cut in the table (no wrapping there), wrapped on the service page. */
export function StartCell({ row, readonly }: { row: Row; readonly: boolean }) {
  const guarded = useGuardedApi()
  const say = useToast()
  const boot = useBusy()
  const u = row.unit
  if (row.timer?.timer) {
    const t = row.timer.timer
    // no calendar: it runs in intervals, as Podman's healthchecks do, or only once after the boot
    const text = t.calendar ? describeCalendar(t.calendar) : t.repeats ? m.units_start_interval() : row.timer.name
    return (
      <span
        className="flex min-w-0 items-center gap-1.5 text-[13px]"
        title={[text !== row.timer.name && text, row.timer.name, t.next && m.units_nextRun({ when: relative(t.next) })].filter(Boolean).join(' · ')}
        suppressHydrationWarning
      >
        <span className="shrink-0 text-muted">
          <Glyph name="clock" size={14} />
        </span>
        <span className="overflow-hidden text-ellipsis wrap-anywhere">{text}</span>
      </span>
    )
  }
  if (row.socket) {
    const listen = row.socket.socket?.listen[0]?.replace(/ \((Stream|Datagram|SequentialPacket)\)$/, '')
    const text = listen ? m.units_start_socketAt({ addr: listen }) : m.units_start_socket()
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-[13px]" title={`${text} · ${row.socket.name}`}>
        <span className="shrink-0 text-muted">
          <Glyph name="plug" size={14} />
        </span>
        <span className="overflow-hidden text-ellipsis wrap-anywhere">{text}</span>
      </span>
    )
  }
  // Quadlet units are generated: they start at boot through [Install] in their file, not systemctl enable.
  const bootable = u && (!!u.quadlet || u.unitFileState === 'enabled' || u.unitFileState === 'disabled')
  if (!bootable)
    return (
      <span className="text-[12px] text-subtle" title={u ? m.units_autostartNotBootable() : undefined}>
        {u ? (u.unitFileState === 'static' ? m.units_start_static() : (u.unitFileState ?? '–')) : m.units_noUnit()}
      </span>
    )
  const name = u.name
  const bootOn = u.quadlet ? !!u.quadlet.boot : u.unitFileState === 'enabled'
  const setBoot = (enabled: boolean) =>
    boot.run('boot', async () => {
      try {
        const r = u.quadlet
          ? await guarded('/api/quadlets/file', { method: 'POST', body: { name: u.quadlet.file, boot: enabled } })
          : await guarded('/api/systemd', { body: { enable: { unit: name, enabled } } })
        if (r) say(enabled ? m.units_bootOn({ name }) : m.units_bootOff({ name }))
      } catch (e) {
        say((e as Error).message, 'bad')
      }
    })
  return (
    <label className="flex w-fit items-center gap-2 text-[13px]">
      <input
        type="checkbox"
        role="switch"
        className="switch"
        aria-label={m.units_autostartAria({ name })}
        aria-checked={bootOn}
        checked={bootOn}
        disabled={readonly || !!boot.busy}
        onChange={(e) => void setBoot(e.target.checked)}
      />
      {boot.busy ? (
        <span className="inline-flex items-center gap-1.5 text-muted" aria-live="polite">
          <Spinner />
          {m.common_applying()}
        </span>
      ) : (
        <span className={bootOn ? 'text-fg' : 'text-muted'}>{bootOn ? m.units_start_boot() : m.units_start_manual()}</span>
      )}
    </label>
  )
}

/** The menu of a service: everything but the main action. */
export function useServiceMenu(row: Row, onRemove: () => void): MenuItem[] {
  const navigate = useNavigate()
  const { run, busy, readonly } = useActions()
  const { unit: u, container: c } = row
  const name = u?.name ?? c!.name
  const target = u ? { kind: 'unit' as const, name: u.name } : { kind: 'container' as const, name: c!.name }
  const active = u ? u.active === 'active' || u.active === 'activating' : c!.state === 'running'
  const slug = rowSlug(row)
  const starter = failedStarter(row)
  return [
    ...(u ? [{ label: m.units_menu_log(), onSelect: () => void navigate({ to: '/units/$name', params: { name: slug }, search: { tab: 'log' } }) }] : []),
    ...(u ? [{ label: u.quadlet ? m.units_editQuadlet() : m.units_editUnit(), onSelect: () => void navigate({ to: '/units/$name', params: { name: slug }, search: { tab: 'config' } }) }] : []),
    ...(c && c.state === 'running' && !c.rootless ? [{ label: m.terminal_menu(), onSelect: () => void navigate({ to: '/terminal', search: { container: c.name } }) }] : []),
    ...(readonly
      ? []
      : [
          ...(starter ? [{ label: m.units_restartAria({ name: starter.name }), onSelect: () => run('restart', { kind: 'unit', name: starter.name }), disabled: busy === starter.name }] : []),
          ...(active ? [{ label: m.units_stopDots(), onSelect: () => run('stop', target), danger: true, disabled: busy === name, separator: true }] : []),
          ...(u?.quadlet ? [{ label: m.units_deleteQuadlet(), onSelect: onRemove, danger: true, separator: !active }] : []),
        ]),
  ]
}
