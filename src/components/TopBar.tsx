import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { pickMsg, useLang } from '~/i18n'
import { toggleEditMode, useEditMode } from '~/lib/edit-mode'
import { duration } from '~/lib/format'
import { useLiveState } from '~/lib/live'
import { m } from '~/paraglide/messages'
import { Glyph, Logo } from './Glyph'
import { JobChip } from './Jobs'
import { Dot } from './Status'
import { UnlockChip } from './Unlock'

/** The bar above every page: the way to the start page, the host, search, a running job, the unlock and the time. */
export function TopBar({ start, onSearch }: { start: boolean; onSearch: () => void }) {
  const { snapshot, connected } = useLiveState()
  const h = snapshot.host
  const sources = Object.entries(snapshot.sources).filter(([, s]) => !s.ok && s.error)
  return (
    <header className="topbar glass">
      <Link to="/" activeOptions={{ exact: true }} className="flex shrink-0 items-center gap-2.5 rounded-lg p-1 text-fg no-underline hover:text-fg" aria-label="Quadeck">
        <Logo size={26} />
        <span className="font-cond text-[18px] font-semibold max-md:hidden">Quadeck</span>
      </Link>
      <Link
        to="/hardware"
        className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-[13px] text-subtle no-underline hover:bg-white/8 hover:text-fg"
        title={[h.os, h.systemdVersion && `systemd ${h.systemdVersion}`, h.podmanVersion && `Podman ${h.podmanVersion}`].filter(Boolean).join(' · ')}
      >
        <Dot tone={connected ? 'ok' : 'warn'} label={connected ? m.shell_bar_connected() : m.shell_bar_connecting()} />
        <span className="truncate font-medium text-fg">{h.hostname}</span>
        <span className="truncate max-lg:hidden">
          {h.os} · {m.shell_bar_uptime({ duration: duration(h.uptimeSec) })}
        </span>
      </Link>
      {snapshot.readonly && <span className="chip max-sm:hidden">{m.shell_bar_readonly()}</span>}
      {sources.length > 0 && (
        <span className="flex items-center gap-1.5 text-[12px] text-warn-fg max-md:hidden" title={sources.map(([k, s]) => `${sourceLabel(k)}: ${s.error}`).join('\n')} role="status">
          <Glyph name="bolt" size={14} />
          {m.shell_sources_problems({ list: sources.map(([k]) => sourceLabel(k)).join(', ') })}
        </span>
      )}
      <span className="grow" />
      <button type="button" className="searchbtn" onClick={onSearch} aria-keyshortcuts="Control+K" aria-label={m.shell_bar_search()}>
        <Glyph name="search" size={15} strokeWidth={2} />
        <span className="min-w-0 grow truncate text-left max-md:hidden">{m.shell_bar_searchFull()}</span>
        <kbd className="shrink-0 whitespace-nowrap max-md:hidden">{m.shell_bar_searchKey()}</kbd>
      </button>
      <JobChip />
      {start && <EditButton />}
      <UnlockChip />
      <Clock />
    </header>
  )
}

/** Start page only: customize the layout. Phones show just the icon. */
function EditButton() {
  const editing = useEditMode()
  const label = editing ? m.overview_edit_done() : m.overview_edit_edit()
  return (
    <button
      type="button"
      className={`btn sm max-md:!size-9 max-md:!p-0 max-md:justify-center ${editing ? 'primary' : ''}`}
      onClick={toggleEditMode}
      aria-pressed={editing}
      aria-label={label}
      title={m.overview_edit_toggleTitle()}
    >
      <Glyph name={editing ? 'check' : 'edit'} size={14} strokeWidth={2} />
      <span className="max-md:hidden">{label}</span>
    </button>
  )
}

/** Date and time of this browser. Empty in the server render, which doesn't know its time zone. */
function Clock() {
  const lang = useLang()
  const [now, setNow] = useState<Date>()
  useEffect(() => {
    setNow(new Date())
    const t = setInterval(() => setNow(new Date()), 5000)
    return () => clearInterval(t)
  }, [])
  return (
    <time className="shrink-0 pl-1 text-[13px] font-medium whitespace-nowrap tabular-nums max-lg:hidden">
      {now?.toLocaleString(lang === 'de' ? 'de-DE' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
    </time>
  )
}

const sourceLabel = (k: string) =>
  pickMsg(
    { podman: m.shell_sources_podman, systemd: m.shell_sources_systemd, caddy: m.shell_sources_caddy, disks: m.shell_sources_disks, system: m.shell_sources_system, smart: m.shell_sources_smart },
    k,
  ) ?? k
