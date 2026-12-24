import { THEMES, type Theme } from '~/lib/theme'
import { m } from '~/paraglide/messages'
import { localeOf, msg } from '~/shared/i18n'
import type { Snapshot } from '~/shared/types'
import { unitLabel } from '~/shared/units'

export type PaletteAction =
  | {
      kind: 'navigate'
      to:
        | '/'
        | '/services'
        | '/units'
        | '/journal'
        | '/system'
        | '/quadlets'
        | '/shares'
        | '/backups'
        | '/ssh'
        | '/disks'
        | '/files'
        | '/users'
        | '/hardware'
        | '/podman'
        | '/settings'
        | '/network'
        | '/proxy'
        | '/notifications'
        | '/terminal'
      search?: Record<string, string>
    }
  | { kind: 'open'; url: string }
  | { kind: 'unit'; action: 'start' | 'stop' | 'restart'; name: string }
  | { kind: 'theme'; theme: Theme }

export interface PaletteItem {
  id: string
  /** Section id (German, also used for ranking); shown via sectionLabel(). */
  section: 'Seiten' | 'Services' | 'Units' | 'Journal'
  label: string
  hint?: string
  keywords: string
  action: PaletteAction
}

/** Everything the palette can jump to or run, from the live snapshot. */
export function paletteItems(s: Omit<Snapshot, 'system'>, readonly: boolean): PaletteItem[] {
  const items: PaletteItem[] = [
    { id: 'p:/', section: 'Seiten', label: msg(m.overview_title), keywords: 'dashboard start home übersicht overview', action: { kind: 'navigate', to: '/' } },
    {
      id: 'p:/?edit',
      section: 'Seiten',
      label: msg(m.palette_page_editOverview),
      keywords: 'dashboard widgets layout bearbeiten edit hinzufügen add',
      action: { kind: 'navigate', to: '/', search: { edit: '1' } },
    },
    { id: 'p:/units', section: 'Seiten', label: 'Units', keywords: 'container dienste systemd quadlets services', action: { kind: 'navigate', to: '/units' } },
    { id: 'p:/units?failed', section: 'Seiten', label: msg(m.palette_page_failedUnits), keywords: 'failed fehler error', action: { kind: 'navigate', to: '/units', search: { filter: 'failed' } } },
    { id: 'p:/journal', section: 'Seiten', label: 'Journal', keywords: 'logs journalctl', action: { kind: 'navigate', to: '/journal' } },
    { id: 'p:/quadlets', section: 'Seiten', label: msg(m.palette_page_editQuadlets), keywords: 'editor container datei compose import file edit', action: { kind: 'navigate', to: '/quadlets' } },
    {
      id: 'p:/quadlets?new',
      section: 'Seiten',
      label: msg(m.palette_page_newContainer),
      keywords: 'quadlet container anlegen neu new create',
      action: { kind: 'navigate', to: '/quadlets', search: { new: 'true' } },
    },
    {
      id: 'p:/hardware?boot',
      section: 'Seiten',
      label: msg(m.palette_page_bootRestart),
      keywords: 'neustart reboot boot systemd-boot bootctl kernel parameter cmdline uefi bios restart',
      action: { kind: 'navigate', to: '/hardware', search: { tab: 'boot' } },
    },
    {
      id: 'p:/podman?settings',
      section: 'Seiten',
      label: msg(m.palette_page_podmanSettings),
      keywords: 'auto-update timer registries containers.conf podman settings',
      action: { kind: 'navigate', to: '/podman', search: { tab: 'settings' } },
    },
    {
      id: 'p:/podman',
      section: 'Seiten',
      label: msg(m.palette_page_podman),
      keywords: 'podman images volumes aufräumen speicher prune secrets passwörter cleanup storage passwords',
      action: { kind: 'navigate', to: '/podman' },
    },
    { id: 'p:/network', section: 'Seiten', label: msg(m.shell_nav_network), keywords: 'netzwerk ip ports firewall geräte dns speedtest network devices', action: { kind: 'navigate', to: '/network' } },
    { id: 'p:/proxy', section: 'Seiten', label: msg(m.proxy_title), keywords: 'caddy domain https zertifikat certificate subdomain', action: { kind: 'navigate', to: '/proxy' } },
    { id: 'p:/terminal', section: 'Seiten', label: msg(m.shell_nav_terminal), keywords: 'shell konsole console bash', action: { kind: 'navigate', to: '/terminal' } },
    {
      id: 'p:/notifications',
      section: 'Seiten',
      label: msg(m.settings_tab_notifications),
      keywords: 'benachrichtigungen alarm mail telegram ntfy webhook alerts notifications',
      action: { kind: 'navigate', to: '/notifications' },
    },
    {
      id: 'p:/settings?tab=account',
      section: 'Seiten',
      label: msg(m.password_row),
      keywords: 'passwort konto sitzungen passkeys password account sessions',
      action: { kind: 'navigate', to: '/settings', search: { tab: 'account' } },
    },
    {
      id: 'p:/settings?tab=changes',
      section: 'Seiten',
      label: msg(m.settings_tab_changes),
      keywords: 'änderungen protokoll wer hat audit log changes history',
      action: { kind: 'navigate', to: '/settings', search: { tab: 'changes' } },
    },
    {
      id: 'p:/settings',
      section: 'Seiten',
      label: msg(m.settings_title),
      keywords: 'einstellungen darstellung farbschema sprache passkeys abmelden plugins settings appearance theme language logout',
      action: { kind: 'navigate', to: '/settings' },
    },
    { id: 'p:/shares', section: 'Seiten', label: msg(m.shares_page_title), keywords: 'shares smb samba nfs exports netzlaufwerk freigaben network drive', action: { kind: 'navigate', to: '/shares' } },
    {
      id: 'p:/disks',
      section: 'Seiten',
      label: msg(m.palette_page_disksSmart),
      keywords: 'smart smartctl platten disks hdd ssd nvme selbsttest sektoren festplatten self-test sectors',
      action: { kind: 'navigate', to: '/disks' },
    },
    {
      id: 'p:/disks?mounts',
      section: 'Seiten',
      label: msg(m.palette_page_mountDisks),
      keywords: 'fstab mount einhängen mounten platte festplatte nofail uuid disk',
      action: { kind: 'navigate', to: '/disks', search: { tab: 'mounts' } },
    },
    {
      id: 'p:/disks?space',
      section: 'Seiten',
      label: msg(m.space_palette),
      keywords: 'speicherplatz belegung voll platz ordner größe aufräumen filelight du ncdu disk usage space full folder size',
      action: { kind: 'navigate', to: '/disks', search: { tab: 'space' } },
    },
    {
      id: 'p:/files',
      section: 'Seiten',
      label: msg(m.files_explorer_files),
      keywords: 'dateien explorer ordner kopieren verschieben umbenennen löschen files folder copy move rename delete',
      action: { kind: 'navigate', to: '/files' },
    },
    {
      id: 'p:/hardware',
      section: 'Seiten',
      label: 'Hardware',
      keywords:
        'hardware cpu prozessor ram arbeitsspeicher steckplatz mainboard bios gpu grafik usb pcie sata sensoren lüfter temperatur zigbee processor memory slot graphics sensors fan temperature',
      action: { kind: 'navigate', to: '/hardware' },
    },
    {
      id: 'p:/users',
      section: 'Seiten',
      label: msg(m.users_title),
      keywords: 'benutzer konten user account passwort gruppen sudo wheel admin sperren samba useradd users password groups lock',
      action: { kind: 'navigate', to: '/users' },
    },
    { id: 'p:/backups', section: 'Seiten', label: 'Backups', keywords: 'backup sicherung restic snapshot wiederherstellen restore datensicherung', action: { kind: 'navigate', to: '/backups' } },
    { id: 'p:/ssh', section: 'Seiten', label: 'SSH', keywords: 'ssh schlüssel authorized_keys sshd passwort login fingerprint keys password', action: { kind: 'navigate', to: '/ssh' } },
    { id: 'p:/system', section: 'Seiten', label: 'Updates', keywords: 'system pakete upgrade pacman apt dnf aur packages updates', action: { kind: 'navigate', to: '/system' } },
    {
      id: 'p:/system?containers',
      section: 'Seiten',
      label: msg(m.palette_page_containerUpdates),
      keywords: 'container images podman auto-update registry pull updates',
      action: { kind: 'navigate', to: '/system', search: { tab: 'containers' } },
    },
    {
      id: 'p:/system?packages',
      section: 'Seiten',
      label: msg(m.palette_page_installedPackages),
      keywords: 'system pakete deinstallieren entfernen verwaist orphans packages installed uninstall remove',
      action: { kind: 'navigate', to: '/system', search: { tab: 'packages' } },
    },
    ...THEMES.map((theme) => ({
      id: `theme:${theme}`,
      section: 'Seiten' as const,
      label: msg(m.theme_paletteItem, {
        theme: msg({ quadeck: m.theme_quadeck, nord: m.theme_nord, ocean: m.theme_ocean, amethyst: m.theme_amethyst, copper: m.theme_copper, light: m.theme_light }[theme]),
      }),
      keywords: `farbschema farben theme design aussehen color scheme appearance ${theme}`,
      action: { kind: 'theme' as const, theme },
    })),
  ]
  for (const g of s.services) {
    for (const svc of g.items) {
      items.push({
        id: `s:${svc.key}`,
        section: 'Services',
        label: svc.name,
        hint: svc.host,
        keywords: `${svc.host} ${g.name} ${svc.container ?? ''} öffnen open`,
        action: { kind: 'open', url: svc.url },
      })
    }
  }
  // Units worth acting on: containers/Quadlets, failed ones, and services that run.
  const units = s.units.filter((u) => u.kind === 'quadlet' || u.active === 'failed' || (u.kind === 'service' && u.active === 'active' && u.sub === 'running'))
  for (const u of units) {
    const active = u.active === 'active'
    if (!readonly) {
      if (active) {
        items.push({
          id: `u:restart:${u.name}`,
          section: 'Units',
          label: msg(m.units_restartAria, { name: unitLabel(u) }),
          keywords: `restart neustart ${u.description}`,
          action: { kind: 'unit', action: 'restart', name: u.name },
        })
        items.push({
          id: `u:stop:${u.name}`,
          section: 'Units',
          label: msg(m.palette_action_stopUnit, { unit: unitLabel(u) }),
          keywords: `stop stopp ${u.description}`,
          action: { kind: 'unit', action: 'stop', name: u.name },
        })
      } else {
        const a = u.active === 'failed' ? 'restart' : 'start'
        items.push({
          id: `u:${a}:${u.name}`,
          section: 'Units',
          label: a === 'restart' ? msg(m.units_restartAria, { name: unitLabel(u) }) : msg(m.units_startAria, { name: unitLabel(u) }),
          keywords: `start ${u.description}`,
          action: { kind: 'unit', action: a, name: u.name },
        })
      }
    }
    items.push({ id: `j:${u.name}`, section: 'Journal', label: `Journal: ${unitLabel(u)}`, keywords: `logs ${u.description}`, action: { kind: 'navigate', to: '/journal', search: { unit: u.name } } })
  }
  return items
}

/** Visible heading of a palette section. */
export function sectionLabel(section: PaletteItem['section']): string {
  return section === 'Seiten' ? msg(m.palette_section_pages) : section
}

/**
 * Every query word must appear in label, hint or keywords. Ranking: label
 * starts with the query, then a word of the label does, then the rest; pages
 * and services before unit actions.
 */
export function filterPalette(items: PaletteItem[], query: string, limit = 40): PaletteItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return items.filter((i) => i.section === 'Seiten' || i.section === 'Services').slice(0, limit)
  const words = q.split(/\s+/)
  const sectionRank = { Seiten: 0, Services: 1, Units: 2, Journal: 3 }
  return items
    .filter((i) => {
      const hay = `${i.label} ${i.hint ?? ''} ${i.keywords}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
    .map((i) => {
      const l = i.label.toLowerCase()
      const score = l.startsWith(q) ? 0 : l.split(/[\s.:-]+/).some((w) => w.startsWith(words[0]!)) ? 1 : 2
      return { i, score }
    })
    .sort((a, b) => a.score - b.score || sectionRank[a.i.section] - sectionRank[b.i.section] || a.i.label.localeCompare(b.i.label, localeOf()))
    .slice(0, limit)
    .map((x) => x.i)
}
