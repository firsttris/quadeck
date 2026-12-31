import type { Nav } from '@speicherstadt/docs'

/**
 * The sidebar: file without .md, then its English and German name, also the title of a page without its own `title:`.
 * A new page in docs/ is added here.
 */
export const nav: Nav = [
  ['index', 'Start', 'Start'],
  ['overview', 'Overview', 'Übersicht'],
  {
    label: ['Getting started', 'Erste Schritte'],
    items: [
      ['installation', 'Installation', 'Installation'],
      ['dashboard', 'Start page and apps', 'Startseite und Apps'],
      ['plugins', 'Plugins', 'Plugins'],
    ],
  },
  {
    label: ['Services', 'Dienste'],
    items: [
      ['quadlets', 'Units and Quadlets', 'Units und Quadlets'],
      ['systemd', 'systemd editor and timers', 'systemd-Editor und Timer'],
      ['updates', 'Updates and packages', 'Updates und Pakete'],
    ],
  },
  {
    label: ['Storage', 'Speicher'],
    items: [
      ['disks', 'Disks and files', 'Festplatten und Dateien'],
      ['backups', 'Backups', 'Backups'],
      ['shares', 'Shares', 'Freigaben'],
    ],
  },
  {
    label: ['Server', 'Server'],
    items: [
      ['hardware', 'Hardware', 'Hardware'],
      ['users', 'Users', 'Benutzer'],
      ['ssh', 'SSH', 'SSH'],
      ['terminal', 'Terminal', 'Terminal'],
      ['network', 'Network', 'Netzwerk'],
      ['notifications', 'Notifications', 'Benachrichtigungen'],
    ],
  },
  {
    label: ['Background', 'Hintergrund'],
    items: [
      ['security', 'Security', 'Sicherheit'],
      ['development', 'Development', 'Entwicklung'],
    ],
  },
]
