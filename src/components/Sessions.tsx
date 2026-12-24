import { useEffect, useState } from 'react'
import { api } from '~/lib/api'
import { dateTime } from '~/lib/format'
import { deviceName } from '~/lib/user-agent'
import { m } from '~/paraglide/messages'
import type { SessionInfo } from '~/server/auth'
import { BusyButton } from './Busy'
import { InsecureHint } from './InsecureHint'
import { Modal } from './Modal'
import { useToast } from './Toast'

/** Where the admin is logged in: every session, each can be ended. */
export function SessionsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [list, setList] = useState<SessionInfo[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => api<{ sessions: SessionInfo[] }>('/api/auth/sessions', { method: 'GET' }).then((r) => setList(r.sessions))

  // biome-ignore lint/correctness/useExhaustiveDependencies: load each time the dialog opens
  useEffect(() => {
    if (!open) return
    setError('')
    load().catch((e) => setError((e as Error).message))
  }, [open])

  const end = async (path: string) => {
    setBusy(true)
    setError('')
    try {
      await api(path, { method: 'DELETE' })
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={m.sessions_title()} busy={busy}>
      <p className="m-0 text-[13px] text-muted">{m.sessions_intro()}</p>
      <ul className="m-0 flex max-h-[50vh] list-none flex-col gap-2 overflow-y-auto p-0">
        {list?.map((s) => (
          <li key={s.id} data-testid="session-row" className="flex items-center gap-3 rounded-[8px] border border-rim px-3 py-2">
            <div className="flex min-w-0 grow flex-col">
              <span className="truncate text-[13px] font-medium" title={s.userAgent ?? undefined}>
                {deviceName(s.userAgent) ?? m.sessions_unknown()}
                {s.current && <span className="text-accent"> · {m.sessions_current()}</span>}
              </span>
              <span className="text-[12px] text-faint">
                {s.address && `${s.address} · `}
                {m.sessions_since({ date: dateTime(s.createdAt) })}
                {s.lastSeenAt && !s.current && ` · ${m.sessions_lastSeen({ date: dateTime(s.lastSeenAt) })}`}
              </span>
            </div>
            {!s.current && (
              <button type="button" className="btn sm" disabled={busy} onClick={() => void end(`/api/auth/sessions/${s.id}`)}>
                {m.sessions_end()}
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="m-0 text-[13px] text-bad-fg">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {(list?.length ?? 0) > 1 && (
          <button type="button" className="btn" disabled={busy} onClick={() => void end('/api/auth/sessions')}>
            {m.sessions_endOthers()}
          </button>
        )}
        <button type="button" className="btn primary" onClick={onClose}>
          {m.common_close()}
        </button>
      </div>
    </Modal>
  )
}

export function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setError('')
  }, [open])
  const field = (name: string, label: string, autoComplete: string) => (
    <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
      {label}
      <input name={name} type="password" required minLength={name === 'current' ? undefined : 10} autoFocus={name === 'current'} autoComplete={autoComplete} className="field" />
    </label>
  )
  return (
    <Modal open={open} onClose={onClose} title={m.password_title()} busy={busy}>
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          if (f.get('password') !== f.get('password2')) return setError(m.shell_setup_mismatch())
          setBusy(true)
          setError('')
          try {
            await api('/api/auth/password', { body: { current: f.get('current'), password: f.get('password') } })
            toast(m.password_changed())
            onClose()
          } catch (err) {
            setError((err as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <p className="m-0 text-[13px] text-muted">{m.password_intro()}</p>
        <InsecureHint />
        {field('current', m.password_current(), 'current-password')}
        {field('password', m.shell_setup_password(), 'new-password')}
        {field('password2', m.shell_setup_repeat(), 'new-password')}
        {error && (
          <p role="alert" className="m-0 text-[13px] text-bad-fg">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            {m.common_cancel()}
          </button>
          <BusyButton type="submit" className="btn primary" busy={busy} busyLabel={m.common_working()}>
            {m.password_submit()}
          </BusyButton>
        </div>
      </form>
    </Modal>
  )
}
