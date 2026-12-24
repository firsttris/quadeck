// The apps in the dock and the pages that belong to each. Pages keep their own addresses; an app with
// more than one part shows them as sections in the window's header.

import { m } from '~/paraglide/messages'
import type { Snapshot } from '~/shared/types'

export type AppId = 'files' | 'units' | 'disks' | 'backups' | 'system' | 'network' | 'terminal' | 'settings'
export type AppPage =
  | '/files'
  | '/shares'
  | '/units'
  | '/podman'
  | '/journal'
  | '/disks'
  | '/backups'
  | '/system'
  | '/network'
  | '/proxy'
  | '/terminal'
  | '/settings'
  | '/notifications'
  | '/users'
  | '/hardware'

export interface AppSection {
  to: AppPage
  label: () => string
  /** Other pages of this section, so it stays marked on them. */
  also?: string[]
}

export interface App {
  id: AppId
  label: () => string
  /** The first one is where the dock leads. */
  sections: [AppSection, ...AppSection[]]
}

const single = (id: AppId, to: AppPage, label: () => string): App => ({ id, label, sections: [{ to, label }] })

/** In the order of the dock; each inner list is a group with a divider after it. */
export const APP_GROUPS: App[][] = [
  [
    {
      id: 'files',
      label: () => m.shell_nav_files(),
      sections: [
        { to: '/files', label: () => m.shell_nav_files() },
        { to: '/shares', label: () => m.shell_nav_shares() },
      ],
    },
    {
      id: 'units',
      label: () => m.shell_nav_units(),
      sections: [
        { to: '/units', label: () => m.shell_nav_units(), also: ['/quadlets', '/systemd'] },
        { to: '/podman', label: () => 'Podman' },
        { to: '/journal', label: () => m.shell_nav_journal() },
      ],
    },
  ],
  [
    single('disks', '/disks', () => m.shell_nav_disks()),
    single('backups', '/backups', () => m.shell_nav_backups()),
    single('system', '/system', () => m.shell_nav_system()),
    {
      id: 'network',
      label: () => m.shell_nav_network(),
      sections: [
        { to: '/network', label: () => m.shell_nav_network() },
        { to: '/proxy', label: () => m.proxy_title() },
      ],
    },
  ],
  [
    single('terminal', '/terminal', () => m.shell_nav_terminal()),
    {
      id: 'settings',
      label: () => m.shell_nav_settings(),
      sections: [
        { to: '/settings', label: () => m.shell_nav_general() },
        { to: '/notifications', label: () => m.settings_tab_notifications() },
        { to: '/users', label: () => m.shell_nav_access(), also: ['/ssh'] },
        { to: '/hardware', label: () => m.shell_nav_host() },
      ],
    },
  ],
]

export const APPS = APP_GROUPS.flat()

/** Phones have room for four apps in the dock: those whose number says that something needs attention, and the files. */
const PHONE_DOCK: AppId[] = ['files', 'units', 'disks', 'backups']
export const inPhoneDock = (app: App) => PHONE_DOCK.includes(app.id)
/** On phones the others lie on the start page, below the apps of the server. */
export const PHONE_HOME = APPS.filter((app) => !inPhoneDock(app))
/** Id of such an app's block in the page layout. */
export const ownAppId = (id: AppId) => `app:${id}`

const under = (path: string, page: string) => path === page || path.startsWith(`${page}/`)

/** The app and its section a page belongs to; undefined on the start page. */
export function appAt(path: string): { app: App; section: AppSection } | undefined {
  for (const app of APPS) {
    const section = app.sections.find((s) => [s.to, ...(s.also ?? [])].some((page) => under(path, page)))
    if (section) return { app, section }
  }
  return undefined
}

/** What needs attention, as the number on the app's icon. */
export function appBadge(id: AppId, s: Pick<Snapshot, 'units' | 'smart' | 'backup'>): number {
  if (id === 'units') return s.units.filter((u) => u.active === 'failed').length
  if (id === 'disks') return (s.smart ?? []).filter((d) => d.level !== 'ok').length
  if (id === 'backups') return (s.backup?.lastStatus === 'failed' ? 1 : 0) + (s.backup?.stale?.length ?? 0)
  return 0
}
