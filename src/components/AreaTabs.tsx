import type { ReactNode } from 'react'
import { m } from '~/paraglide/messages'
import { PageTabs } from './PageTabs'

// Pages that belong together share one section of an app and one row of tabs: each keeps its own
// address, so links and bookmarks keep working.

export type SettingsTab = 'appearance' | 'notifications' | 'plugins' | 'account'

export function SettingsTabs({ current }: { current: SettingsTab }) {
  return (
    <PageTabs
      label={m.settings_tabs()}
      current={current}
      tabs={[
        { key: 'appearance', label: m.settings_tab_appearance(), link: { to: '/settings', search: {} } },
        { key: 'notifications', label: m.settings_tab_notifications(), link: { to: '/notifications' } },
        { key: 'plugins', label: m.settings_tab_plugins(), link: { to: '/settings', search: { tab: 'plugins' } } },
        { key: 'account', label: m.settings_tab_account(), link: { to: '/settings', search: { tab: 'account' } } },
      ]}
    />
  )
}

export function AccessTabs({ current, children }: { current: 'users' | 'ssh'; children?: ReactNode }) {
  return (
    <PageTabs
      label={m.access_tabs()}
      current={current}
      tabs={[
        { key: 'users', label: m.access_tab_users(), link: { to: '/users', search: {} } },
        { key: 'ssh', label: m.access_tab_ssh(), link: { to: '/ssh' } },
      ]}
    >
      {children}
    </PageTabs>
  )
}
