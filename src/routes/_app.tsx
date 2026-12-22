import { createFileRoute, Link, Outlet, redirect, useRouterState } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActionsProvider } from '~/components/Actions'
import { CommandPalette } from '~/components/CommandPalette'
import { Glyph, Logo } from '~/components/Glyph'
import { JobChip, JobsProvider } from '~/components/Jobs'
import { Dot } from '~/components/Status'
import { ToastProvider } from '~/components/Toast'
import { UnlockChip, UnlockProvider } from '~/components/Unlock'
import { pickMsg } from '~/i18n'
import { setCsrfToken } from '~/lib/api'
import { toggleEditMode, useEditMode } from '~/lib/edit-mode'
import { duration } from '~/lib/format'
import { LiveProvider, useLiveState } from '~/lib/live'
import { getInitialSnapshot } from '~/lib/server-fns'
import { setSidebarCollapsed, useSidebarCollapsed } from '~/lib/sidebar'
import { m } from '~/paraglide/messages'

export const Route = createFileRoute('/_app')({
  beforeLoad: ({ context }) => {
    if (context.auth.state === 'setup') throw redirect({ to: '/setup' })
    if (context.auth.state !== 'ok') throw redirect({ to: '/login' })
    return { csrf: context.auth.csrf, readonly: context.auth.readonly }
  },
  loader: () => getInitialSnapshot(),
  staleTime: Infinity, // live updates come via SSE
  component: AppLayout,
})

function AppLayout() {
  const initial = Route.useLoaderData()
  const { csrf, readonly } = Route.useRouteContext()
  setCsrfToken(csrf)
  useEffect(() => setCsrfToken(csrf), [csrf])
  const [palette, setPalette] = useState(false)
  const [menu, setMenu] = useState(false)
  const closeMenu = useCallback(() => setMenu(false), [])
  return (
    <ToastProvider>
      <LiveProvider initial={initial}>
        <UnlockProvider>
          <JobsProvider>
            <ActionsProvider readonly={readonly}>
              <div className="shell">
                <Sidebar open={menu} onClose={closeMenu} />
                <div className="flex min-w-0 flex-col">
                  <TopBar onMenu={() => setMenu(true)} onSearch={() => setPalette(true)} />
                  <main id="main" className="box-border flex w-full min-w-0 flex-col gap-4 px-4 pt-5 pb-12 md:px-7">
                    <Outlet />
                  </main>
                </div>
              </div>
              <CommandPalette open={palette} onOpenChange={setPalette} />
            </ActionsProvider>
          </JobsProvider>
        </UnlockProvider>
      </LiveProvider>
    </ToastProvider>
  )
}

type To = '/' | '/units' | '/podman' | '/journal' | '/disks' | '/files' | '/shares' | '/backups' | '/network' | '/system' | '/hardware' | '/users' | '/terminal' | '/settings'
type NavItem = { to: To; label: string; glyph: string; badge: number; also?: string[] }

/** The sections and the pages that belong to each (so the entry stays marked on its sub-pages). */
function useNav(): { title?: string; items: NavItem[] }[] {
  const { snapshot } = useLiveState()
  const failed = snapshot.units.filter((u) => u.active === 'failed').length
  const smart = (snapshot.smart ?? []).filter((d) => d.level !== 'ok').length
  const backups = (snapshot.backup?.lastStatus === 'failed' ? 1 : 0) + (snapshot.backup?.stale?.length ?? 0)
  return [
    { items: [{ to: '/', label: m.shell_nav_overview(), glyph: 'home', badge: 0, also: ['/services'] }] },
    {
      title: m.shell_nav_services(),
      items: [
        { to: '/units', label: m.shell_nav_units(), glyph: 'layers', badge: failed, also: ['/quadlets', '/systemd'] },
        { to: '/podman', label: 'Podman', glyph: 'box', badge: 0 },
        { to: '/journal', label: m.shell_nav_journal(), glyph: 'journal', badge: 0 },
      ],
    },
    {
      title: m.shell_nav_storage(),
      items: [
        { to: '/disks', label: m.shell_nav_disks(), glyph: 'disk', badge: smart },
        { to: '/files', label: m.shell_nav_files(), glyph: 'file', badge: 0 },
        { to: '/shares', label: m.shell_nav_shares(), glyph: 'folder', badge: 0 },
        { to: '/backups', label: m.shell_nav_backups(), glyph: 'shield', badge: backups },
      ],
    },
    {
      title: m.shell_nav_server(),
      items: [
        { to: '/network', label: m.shell_nav_network(), glyph: 'network', badge: 0 },
        { to: '/system', label: m.shell_nav_system(), glyph: 'upload', badge: 0 },
        { to: '/hardware', label: m.shell_nav_host(), glyph: 'cpu', badge: 0 },
        { to: '/users', label: m.shell_nav_access(), glyph: 'key', badge: 0, also: ['/ssh'] },
        { to: '/terminal', label: m.shell_nav_terminal(), glyph: 'terminal', badge: 0 },
      ],
    },
  ]
}

/** The bar above every page: the sidebar toggle, the host, search, a running job and the unlock. */
function TopBar({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const { snapshot, connected } = useLiveState()
  const collapsed = useSidebarCollapsed()
  const problems = useNav()
    .flatMap((g) => g.items)
    .reduce((n, i) => n + i.badge, 0)
  const h = snapshot.host
  const sources = Object.entries(snapshot.sources).filter(([, s]) => !s.ok && s.error)
  return (
    <header className="topbar">
      <button type="button" className="iconbtn relative md:hidden" onClick={onMenu} aria-label={m.shell_bar_openMenu()}>
        <Glyph name="menu" size={19} strokeWidth={2} />
        {problems > 0 && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-bad" role="img" aria-label={m.shell_bar_problems({ n: problems })} />}
      </button>
      <button
        type="button"
        className="iconbtn max-md:hidden"
        onClick={() => setSidebarCollapsed(!collapsed)}
        aria-label={collapsed ? m.shell_bar_expand() : m.shell_bar_collapse()}
        aria-expanded={!collapsed}
        aria-controls="sidebar"
        aria-keyshortcuts="Control+B"
        title={`${collapsed ? m.shell_bar_expand() : m.shell_bar_collapse()} (${m.shell_bar_collapseKey()})`}
      >
        <Glyph name="sidebar" size={18} />
      </button>
      <Link
        to="/hardware"
        className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-[13px] text-subtle no-underline hover:bg-surface hover:text-fg"
        title={[h.os, h.systemdVersion && `systemd ${h.systemdVersion}`, h.podmanVersion && `Podman ${h.podmanVersion}`].filter(Boolean).join(' · ')}
      >
        <Dot tone={connected ? 'ok' : 'warn'} label={connected ? m.shell_bar_connected() : m.shell_bar_connecting()} />
        <span className="truncate font-medium text-fg">{h.hostname}</span>
        <span className="truncate text-muted max-lg:hidden">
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
      <EditButton />
      <UnlockChip />
    </header>
  )
}

/** Start page only: customize the layout. Phones show just the icon. */
function EditButton() {
  const start = useRouterState({ select: (s) => s.location.pathname === '/' })
  const editing = useEditMode()
  if (!start) return null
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

const sourceLabel = (k: string) =>
  pickMsg(
    { podman: m.shell_sources_podman, systemd: m.shell_sources_systemd, caddy: m.shell_sources_caddy, disks: m.shell_sources_disks, system: m.shell_sources_system, smart: m.shell_sources_smart },
    k,
  ) ?? k

function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const nav = useNav()
  const collapsed = useSidebarCollapsed()

  // Ctrl+B folds the sidebar on wide screens (as in editors).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b') {
        const t = e.target as HTMLElement | null
        if (t?.closest('input, textarea, [contenteditable], .xterm')) return
        if (document.querySelector('dialog[open]') || !window.matchMedia('(min-width: 768px)').matches) return
        e.preventDefault()
        setSidebarCollapsed(document.documentElement.dataset.sidebar !== 'collapsed')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  // The drawer closes when a page is chosen, on Escape, and doesn't let the page behind scroll.
  // biome-ignore lint/correctness/useExhaustiveDependencies: close the drawer on navigation
  useEffect(() => onClose(), [path])
  const closeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const wide = window.matchMedia('(min-width: 768px)')
    const grow = () => wide.matches && onClose()
    wide.addEventListener('change', grow)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    document.documentElement.style.overflow = 'hidden'
    // A modal drawer: focus moves into it, the page behind can't be reached with Tab or a screen
    // reader, and focus goes back where it was when the drawer closes.
    const before = document.activeElement as HTMLElement | null
    const behind = [...document.querySelectorAll<HTMLElement>('main, header')]
    for (const el of behind) el.inert = true
    closeButton.current?.focus()
    return () => {
      wide.removeEventListener('change', grow)
      window.removeEventListener('keydown', key)
      document.documentElement.style.overflow = ''
      for (const el of behind) el.inert = false
      before?.focus?.()
    }
  }, [open, onClose])

  const under = (p: string) => path === p || path.startsWith(`${p}/`)
  const here = (n: NavItem) => (n.to === '/' ? path === '/' || path === '/services' : under(n.to) || !!n.also?.some(under))
  // the rail only applies to wide screens; the drawer always shows names
  const rail = collapsed && !open
  const settings = under('/settings') || under('/notifications')
  return (
    <>
      <div className={`fixed inset-0 z-40 bg-black/55 transition-opacity md:hidden ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`} onClick={onClose} aria-hidden="true" />
      <aside id="sidebar" aria-label={m.shell_nav_navigation()} className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <Link to="/" activeOptions={{ exact: true }} className="flex min-w-0 grow items-center gap-2.5 text-fg no-underline" aria-label="Quadeck">
            <Logo size={26} />
            <span className="nav-label font-cond text-[18px] font-semibold">Quadeck</span>
          </Link>
          <button ref={closeButton} type="button" className="iconbtn md:hidden" onClick={onClose} aria-label={m.shell_bar_closeMenu()}>
            <Glyph name="close" size={18} strokeWidth={2} />
          </button>
        </div>
        <nav aria-label={m.shell_nav_areas()} className="flex grow flex-col gap-px overflow-y-auto px-2 py-2">
          {nav.map((g, i) => (
            <div key={g.title ?? i} role="group" aria-label={g.title} className="flex flex-col gap-px">
              {g.title && <div className="nav-group">{g.title}</div>}
              {g.items.map((n) => (
                <Link
                  key={n.to}
                  to={n.to}
                  // the router alone would mark "/" on every page; which entry is current is decided here
                  activeOptions={{ exact: true, includeSearch: false }}
                  className={`navbtn ${here(n) ? 'on' : ''}`}
                  aria-current={here(n) ? 'page' : undefined}
                  title={rail ? (n.badge > 0 ? `${n.label} (${n.badge})` : n.label) : undefined}
                >
                  <Glyph name={n.glyph} />
                  <span className="nav-label grow">{n.label}</span>
                  {n.badge > 0 && <span className="nav-badge">{n.badge}</span>}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="border-t border-line px-2 py-2">
          <Link
            to="/settings"
            activeOptions={{ exact: true, includeSearch: false }}
            className={`navbtn ${settings ? 'on' : ''}`}
            aria-current={settings ? 'page' : undefined}
            title={rail ? m.shell_nav_settings() : undefined}
          >
            <Glyph name="settings" />
            <span className="nav-label grow">{m.shell_nav_settings()}</span>
          </Link>
        </div>
      </aside>
    </>
  )
}
