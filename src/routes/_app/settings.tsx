import { createFileRoute, Link } from '@tanstack/react-router'
import { type ReactNode, useEffect, useState } from 'react'
import { SettingsTabs } from '~/components/AreaTabs'
import { LangSelect } from '~/components/AuthCard'
import { Glyph } from '~/components/Glyph'
import { PageHeader } from '~/components/PageHeader'
import { PasskeysDialog } from '~/components/Passkeys'
import { Plugins } from '~/components/Plugins'
import { ThemeSelect } from '~/components/ThemeSelect'
import { api } from '~/lib/api'
import { setSidebarCollapsed, useSidebarCollapsed } from '~/lib/sidebar'
import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import type { SelfUpdateReport } from '~/shared/packages'

type Tab = 'plugins' | 'account'

export const Route = createFileRoute('/_app/settings')({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } => ({ tab: s.tab === 'plugins' || s.tab === 'account' ? s.tab : undefined }),
  head: () => ({ meta: [{ title: `${msg(m.settings_title)} · Quadeck` }] }),
  component: SettingsPage,
})

function SettingsPage() {
  const { tab } = Route.useSearch()
  return (
    <>
      <PageHeader title={m.settings_title()} subtitle={m.settings_subtitle()} />
      <SettingsTabs current={tab ?? 'appearance'} />
      {tab === 'plugins' ? <Plugins /> : tab === 'account' ? <Account /> : <Appearance />}
    </>
  )
}

/** One setting: name and explanation on the left, the control on the right (stacked on phones). */
function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line px-4 py-3.5 last:border-0">
      <div className="min-w-[220px] grow basis-0">
        <div className="text-[14px] font-medium">{label}</div>
        {hint && <div className="text-[13px] text-muted">{hint}</div>}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  )
}

function Appearance() {
  const collapsed = useSidebarCollapsed()
  return (
    <section className="panel max-w-[820px]" aria-label={m.settings_tab_appearance()}>
      <Row label={m.theme_label()} hint={m.settings_theme_hint()}>
        <ThemeSelect />
      </Row>
      <Row label={m.settings_language()} hint={m.settings_language_hint()}>
        <LangSelect />
      </Row>
      <Row label={m.settings_sidebar()} hint={m.settings_sidebar_hint()}>
        <fieldset className="m-0 flex gap-1.5 border-0 p-0">
          <legend className="sr-only">{m.settings_sidebar()}</legend>
          <button type="button" className="seg" aria-pressed={!collapsed} onClick={() => setSidebarCollapsed(false)}>
            {m.settings_sidebar_open()}
          </button>
          <button type="button" className="seg" aria-pressed={collapsed} onClick={() => setSidebarCollapsed(true)}>
            {m.settings_sidebar_collapsed()}
          </button>
        </fieldset>
      </Row>
    </section>
  )
}

function Account() {
  const [passkeys, setPasskeys] = useState(false)
  return (
    <section className="panel max-w-[820px]" aria-label={m.settings_tab_account()}>
      <Row label={m.shell_bar_passkeys()} hint={m.settings_passkeys_hint()}>
        <button type="button" className="btn sm" onClick={() => setPasskeys(true)}>
          <Glyph name="key" size={14} />
          {m.settings_passkeys_manage()}
        </button>
        <PasskeysDialog open={passkeys} onClose={() => setPasskeys(false)} />
      </Row>
      <Row label={m.settings_session()}>
        <button
          type="button"
          className="btn sm"
          onClick={async () => {
            await api('/api/auth/logout').catch(() => {})
            window.location.href = '/login'
          }}
        >
          <Glyph name="logout" size={14} />
          {m.shell_bar_logout()}
        </button>
      </Row>
      <Row label={m.settings_version()}>
        <span className="font-mono text-[13px] text-subtle">Quadeck {__APP_VERSION__}</span>
        <NewerQuadeck />
      </Row>
    </section>
  )
}

/** A newer release, as a link to where it is installed. */
function NewerQuadeck() {
  const [r, setR] = useState<SelfUpdateReport | null>(null)
  useEffect(() => {
    fetch('/api/system/quadeck')
      .then((res) => (res.ok ? res.json() : null))
      .then(setR)
      .catch(() => {})
  }, [])
  if (!r?.available || !r.latest) return null
  return (
    <Link to="/system" className="btn sm">
      <Glyph name="download" size={14} /> {m.system_quadeck_available({ version: r.latest })}
    </Link>
  )
}
