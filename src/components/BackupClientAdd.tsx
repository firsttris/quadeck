import { useEffect, useState } from 'react'
import { relative } from '~/lib/format'
import { m } from '~/paraglide/messages'
import { type BackupClient, CLIENT_NAME, clientConnected } from '~/shared/backup'
import { type ClientLink, reviewCommands, setupCommand } from '~/shared/backup-client'
import { BusyButton, Spinner } from './Busy'
import { Modal } from './Modal'

export type Link = ClientLink

/** A new computer: only its name, then the command that connects it. What and when come afterwards. */
export function AddClient({
  clients,
  dataDir,
  onCreate,
  onLink,
  onRefresh,
  onPlan,
  onClose,
}: {
  clients: BackupClient[]
  dataDir: string
  onCreate: (name: string) => Promise<boolean>
  onLink: (name: string) => Promise<Link | undefined>
  onRefresh: () => void
  onPlan: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [link, setLink] = useState<Link | null>(null)
  const [created, setCreated] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const live = link ? clients.find((c) => c.name === name) : undefined

  const create = async () => {
    if (!CLIENT_NAME.test(name)) return setError(m.backup_error_clientName())
    if (created !== name && clients.some((c) => c.name === name)) return setError(m.backup_error_clientExists({ name }))
    setError('')
    setBusy(true)
    try {
      // Created already when only the link failed: try the link again.
      if (created !== name) {
        if (!(await onCreate(name))) return
        setCreated(name)
      }
      const l = await onLink(name)
      if (l) setLink(l)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open wide={!!link} title={m.backup_clients_addTitle()} onClose={onClose} busy={busy}>
      {!link || !live ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <p className="m-0 text-[13px] text-muted">{m.backup_add_text()}</p>
          <label className="flex flex-col gap-1.5 text-[13px]">
            {m.backup_cwiz_name()}
            <input className="field font-mono" value={name} placeholder="laptop" autoFocus disabled={busy} onChange={(e) => setName(e.target.value.trim().toLowerCase())} />
            <span className="text-[12px] text-muted">{m.backup_cwiz_nameHint({ dir: `${dataDir}/${name || 'laptop'}` })}</span>
          </label>
          {error && (
            <p role="alert" className="m-0 text-[13px] text-bad-fg">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" disabled={busy} onClick={onClose}>
              {m.common_cancel()}
            </button>
            <BusyButton type="submit" className="btn primary" busy={busy} busyLabel={m.common_creating()} disabled={busy}>
              {m.backup_add_create()}
            </BusyButton>
          </div>
        </form>
      ) : (
        <>
          <CommandPanel name={name} link={link} client={live} onRefresh={onRefresh} />
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            {clientConnected(live) && !live.plan ? (
              <>
                <button type="button" className="btn" onClick={onClose}>
                  {m.common_close()}
                </button>
                <button type="button" className="btn primary" onClick={() => onPlan(name)}>
                  {m.backup_clients_setPlan()}
                </button>
              </>
            ) : (
              <button type="button" className="btn primary" onClick={onClose}>
                {m.backup_cwiz_done()}
              </button>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}

/** A new setup command for a client (connects it, or renews its access and token). */
export function CommandDialog({ client, onLink, onRefresh, onClose }: { client: BackupClient; onLink: (name: string) => Promise<Link | undefined>; onRefresh: () => void; onClose: () => void }) {
  const [link, setLink] = useState<Link | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let stale = false
    onLink(client.name).then((l) => {
      if (stale) return
      if (l) setLink(l)
      else setFailed(true)
    })
    return () => {
      stale = true
    }
  }, [client.name, onLink])
  return (
    <Modal open wide title={m.backup_command_title({ name: client.name })} onClose={onClose}>
      {link ? (
        <CommandPanel name={client.name} link={link} client={client} onRefresh={onRefresh} />
      ) : failed ? null : (
        <p className="m-0 flex items-center gap-2 text-[13px] text-muted">
          <Spinner /> {m.common_creating()}
        </p>
      )}
      {clientConnected(client) && <p className="m-0 text-[12px] text-muted">{m.backup_command_renews()}</p>}
      <div className="flex justify-end border-t border-line pt-4">
        <button type="button" className="btn primary" onClick={onClose}>
          {m.common_close()}
        </button>
      </div>
    </Modal>
  )
}

/** The command for the computer, how to run it, and whether it has connected. */
function CommandPanel({ name, link, client, onRefresh }: { name: string; link: Link; client: BackupClient; onRefresh: () => void }) {
  const origin = window.location.origin
  // Caddy's local CA only over https (the server checks that too): fetched, checked, then trusted.
  const ca = origin.startsWith('https://') ? link.ca : undefined
  const command = setupCommand(origin, link.token, ca)
  const waiting = !clientConnected(client)

  // While the device runs the command: look more often, so "connected" shows soon after.
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(onRefresh, 5000)
    return () => clearInterval(t)
  }, [waiting, onRefresh])

  return (
    <section className="flex flex-col gap-3 rounded-[12px] border border-accent/35 bg-accent/6 p-4" aria-label={m.backup_client_run()}>
      <h3 className="m-0 text-[14px] font-semibold">{m.backup_client_run()}</h3>
      <ol className="m-0 flex list-none flex-col gap-3 p-0 text-[13px]">
        <Numbered n={1}>{m.backup_cwiz_run1()}</Numbered>
        <Numbered n={2}>
          {m.backup_cwiz_run2()}
          <code className="mt-1.5 block rounded-lg border border-edge bg-well px-3 py-2 font-mono text-[12.5px] break-all select-all" data-testid="client-command">
            {command}
          </code>
          <span className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <button type="button" className="btn sm" onClick={() => void navigator.clipboard?.writeText(command)}>
              {m.backup_client_copy()}
            </button>
            <span suppressHydrationWarning>{m.backup_client_valid({ when: relative(link.expires) })}</span>
          </span>
          <details className="mt-1.5">
            <summary className="cursor-pointer text-subtle">{m.backup_client_review()}</summary>
            <code className="mt-2 block rounded-lg border border-edge bg-well px-3 py-2 font-mono text-[12.5px] break-all whitespace-pre-wrap select-all" data-testid="client-review">
              {reviewCommands(origin, link.token, ca)}
            </code>
            {ca && (
              <span className="mt-1.5 block text-[12px] break-all text-muted" data-testid="client-ca">
                {m.backup_client_caFingerprint({ fingerprint: ca.fingerprint })}
                <br />
                {m.backup_client_caFile({ sha256: ca.sha256 })}
              </span>
            )}
          </details>
          {ca && <span className="mt-1.5 block text-[12px] text-muted">{m.backup_client_caText()}</span>}
        </Numbered>
        <Numbered n={3}>{m.backup_cwiz_run3()}</Numbered>
      </ol>
      {waiting ? (
        <p className="m-0 flex items-center gap-2 text-[13px] text-warn-fg" role="status">
          <Spinner /> {m.backup_cwiz_waiting()}
        </p>
      ) : (
        <p className="m-0 text-[13px] text-ok-fg" role="status" suppressHydrationWarning>
          {client.plan ? m.backup_command_connectedPlan({ name }) : m.backup_command_connected({ name })}
        </p>
      )}
      <p className="m-0 text-[12px] text-muted">{m.backup_client_runText()}</p>
      <details className="text-[13px]">
        <summary className="cursor-pointer text-subtle">{m.backup_client_after()}</summary>
        <pre className="mt-2 mb-0 overflow-x-auto rounded-lg border border-edge bg-well px-3 py-2 font-mono text-[12.5px] leading-relaxed">
          {[
            'quadeck-backup check      # how big, with the exclusions (dry run)',
            'quadeck-backup now        # back up right now',
            'quadeck-backup status     # last backups, next run',
            'quadeck-backup mount      # backups as folders under ~/Backup',
            'quadeck-backup restore ~/Dokumente/x',
            'quadeck-backup scan       # send the folder list to Quadeck',
            'quadeck-backup guide      # steps for an AI agent on this computer',
            'quadeck-backup uninstall  # remove the timers',
          ].join('\n')}
        </pre>
      </details>
    </section>
  )
}

function Numbered({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="grid size-[22px] shrink-0 place-items-center rounded-full bg-raised text-[12px] text-accent-soft">{n}</span>
      <span className="min-w-0 grow pt-0.5">{children}</span>
    </li>
  )
}
