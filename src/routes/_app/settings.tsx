import { createFileRoute, Link } from '@tanstack/react-router'
import { type ReactNode, useEffect, useState } from 'react'
import { SettingsTabs } from '~/components/AreaTabs'
import { LangSelect } from '~/components/AuthCard'
import { Changes } from '~/components/Changes'
import { Glyph } from '~/components/Glyph'
import { GroupLookSelect } from '~/components/GroupLookSelect'
import { PasskeysDialog } from '~/components/Passkeys'
import { Plugins } from '~/components/Plugins'
import { PasswordDialog, SessionsDialog } from '~/components/Sessions'
import { ThemeSelect } from '~/components/ThemeSelect'
import { WallpaperSelect } from '~/components/WallpaperSelect'
import { api } from '~/lib/api'
import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import type { SelfUpdateReport } from '~/shared/packages'

type Tab = 'plugins' | 'account' | 'changes'

export const Route = createFileRoute('/_app/settings')({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } => ({ tab: s.tab === 'plugins' || s.tab === 'account' || s.tab === 'changes' ? s.tab : undefined }),
  head: () => ({ meta: [{ title: `${msg(m.settings_title)} · Quadeck` }] }),
  component: SettingsPage,
})

function SettingsPage() {
  const { tab } = Route.useSearch()
  return (
    <>
      <h1 className="sr-only">{m.settings_title()}</h1>
      <SettingsTabs current={tab ?? 'appearance'} />
      {tab === 'plugins' ? <Plugins /> : tab === 'account' ? <Account /> : tab === 'changes' ? <Changes /> : <Appearance />}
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
  return (
    <section className="panel max-w-[820px]" aria-label={m.settings_tab_appearance()}>
      <Row label={m.theme_label()} hint={m.settings_theme_hint()}>
        <ThemeSelect />
      </Row>
      <Row label={m.wallpaper_label()} hint={m.settings_wallpaper_hint()}>
        <WallpaperSelect />
      </Row>
      <Row label={m.wallpaper_groups()} hint={m.settings_groups_hint()}>
        <GroupLookSelect />
      </Row>
      <Row label={m.settings_language()} hint={m.settings_language_hint()}>
        <LangSelect />
      </Row>
    </section>
  )
}

function Account() {
  const [passkeys, setPasskeys] = useState(false)
  const [password, setPassword] = useState(false)
  const [sessions, setSessions] = useState(false)
  return (
    <section className="panel max-w-[820px]" aria-label={m.settings_tab_account()}>
      <Row label={m.password_row()} hint={m.password_hint()}>
        <button type="button" className="btn sm" onClick={() => setPassword(true)}>
          <Glyph name="lock" size={14} />
          {m.password_change()}
        </button>
        <PasswordDialog open={password} onClose={() => setPassword(false)} />
      </Row>
      <Row label={m.shell_bar_passkeys()} hint={m.settings_passkeys_hint()}>
        <button type="button" className="btn sm" onClick={() => setPasskeys(true)}>
          <Glyph name="key" size={14} />
          {m.settings_passkeys_manage()}
        </button>
        <PasskeysDialog open={passkeys} onClose={() => setPasskeys(false)} />
      </Row>
      <Row label={m.settings_session()} hint={m.sessions_hint()}>
        <button type="button" className="btn sm" onClick={() => setSessions(true)}>
          {m.sessions_show()}
        </button>
        <SessionsDialog open={sessions} onClose={() => setSessions(false)} />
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
