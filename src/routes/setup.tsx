import { createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { AuthCard, AuthError, useHydrated } from '~/components/AuthCard'
import { InsecureHint } from '~/components/InsecureHint'
import { api } from '~/lib/api'
import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'

export const Route = createFileRoute('/setup')({
  validateSearch: (s: Record<string, unknown>): { token?: string } => ({ token: typeof s.token === 'string' ? s.token : undefined }),
  beforeLoad: ({ context }) => {
    if (context.auth.state !== 'setup') throw redirect({ to: '/login' })
  },
  head: () => ({ meta: [{ title: msg(m.page_title_setup) }] }),
  component: Setup,
})

function Setup() {
  const { token } = Route.useSearch()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const hydrated = useHydrated()
  return (
    <AuthCard title={m.shell_setup_title()} subtitle={m.shell_setup_subtitle()}>
      <form
        method="post"
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          if (f.get('password') !== f.get('password2')) {
            setError(m.shell_setup_mismatch())
            return
          }
          setBusy(true)
          setError('')
          try {
            await api('/api/auth/setup', { body: { token: f.get('token'), password: f.get('password') } })
            window.location.href = '/'
          } catch (err) {
            setError((err as Error).message)
            setBusy(false)
          }
        }}
      >
        <InsecureHint />
        <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
          {m.shell_setup_token()}
          <input name="token" required defaultValue={token} autoComplete="off" spellCheck={false} className="field font-mono" />
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
          {m.shell_setup_password()}
          <input name="password" type="password" required minLength={10} autoComplete="new-password" className="field" />
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
          {m.shell_setup_repeat()}
          <input name="password2" type="password" required minLength={10} autoComplete="new-password" className="field" />
        </label>
        {error && <AuthError>{error}</AuthError>}
        <button type="submit" className="btn primary auth-submit justify-center" disabled={busy || !hydrated}>
          <span className="auth-sheen" aria-hidden />
          {m.shell_setup_submit()}
        </button>
      </form>
    </AuthCard>
  )
}
