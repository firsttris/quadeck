import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { m } from '~/paraglide/messages'
import type { BuildInfo } from '~/shared/quadlets'
import { BusyButton } from './Busy'
import { Glyph } from './Glyph'
import { Modal } from './Modal'
import { useToast } from './Toast'
import { useGuardedApi } from './Unlock'

// A .build Quadlet on its service page: what it builds, from which Containerfile, which containers
// run the image, and "Rebuild": systemctl restart of the build unit (systemd waits for the build;
// its output is in the service's log), then a restart of those containers if wanted.

/** The facts of one .build file, loaded from the server; null until they are there. */
export function useBuildInfo(file: string | undefined): BuildInfo | null {
  const [info, setInfo] = useState<BuildInfo | null>(null)
  useEffect(() => {
    if (!file) return
    fetch(`/api/quadlets/file?name=${encodeURIComponent(file)}&build`)
      .then((r) => (r.ok ? (r.json() as Promise<BuildInfo>) : { users: [] }))
      .then(setInfo)
      .catch(() => setInfo({ users: [] }))
  }, [file])
  return info
}

const slug = (unit: string) => unit.replace(/\.service$/, '')
const dirOf = (p: string) => p.replace(/\/[^/]*$/, '') || '/'

/** What the build makes and who uses it (the overview of a build service). */
export function BuildFacts({ file, info }: { file: string; info: BuildInfo | null }) {
  if (!info) return <p className="m-0 text-[13px] text-muted">{m.service_loading()}</p>
  return (
    <section className="panel px-4 py-1.5" aria-label={m.build_title()}>
      <dl className="m-0">
        <Row label={m.build_image()}>{info.tag ? <span className="font-mono text-[12.5px]">{info.tag}</span> : <span className="text-muted">{m.build_noTag()}</span>}</Row>
        <Row label={m.build_containerfile()}>
          {info.containerfile ? (
            <span className="flex flex-col gap-0.5">
              <span className="font-mono text-[12.5px] break-all">{info.containerfile}</span>
              <Link to="/files" search={{ path: dirOf(info.containerfile) }} className="text-[13px]">
                {m.build_openFiles()}
              </Link>
            </span>
          ) : (
            <span className="font-mono text-[12.5px]">{info.file ?? '–'}</span>
          )}
        </Row>
        {info.context && (
          <Row label={m.build_context()}>
            <span className="font-mono text-[12.5px]">{info.context}</span>
          </Row>
        )}
        <Row label={m.build_usedBy()}>
          {info.users.length ? (
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              {info.users.map((u) => (
                <Link key={u.name} to="/units/$name" params={{ name: slug(u.unit) }} className="font-mono text-[12.5px]">
                  {slug(u.unit)}
                </Link>
              ))}
            </span>
          ) : (
            <span className="text-[13px] text-muted">{m.build_unused({ image: file.split('/').pop()! })}</span>
          )}
        </Row>
      </dl>
    </section>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(110px,140px)_minmax(0,1fr)] gap-3 border-b border-line py-2.5 text-[13px] last:border-0">
      <dt className="text-muted">{label}</dt>
      <dd className="m-0 min-w-0 break-words">{children}</dd>
    </div>
  )
}

/** "Rebuild …": confirm, build (the log tab shows the output), then restart the containers that run the image. */
export function RebuildButton({ unit, info }: { unit: string; info: BuildInfo | null }) {
  const [open, setOpen] = useState(false)
  const [restart, setRestart] = useState(true)
  const [busy, setBusy] = useState(false)
  const guarded = useGuardedApi()
  const say = useToast()
  const navigate = useNavigate()
  const users = info?.users ?? []
  const go = async () => {
    setBusy(true)
    try {
      // the output arrives in the log while systemd runs the build
      void navigate({ to: '/units/$name', params: { name: slug(unit) }, search: { tab: 'log' } })
      const built = await guarded('/api/units', { body: { action: 'restart', name: unit } })
      if (!built) return
      setOpen(false)
      const restarted: string[] = []
      if (restart)
        for (const u of users) {
          if (await guarded('/api/units', { body: { action: 'restart', name: u.unit } })) restarted.push(slug(u.unit))
        }
      // one message for all of it, so nothing is replaced before it can be read
      say(restarted.length ? m.build_doneRestarted({ tag: info?.tag ?? unit, names: restarted.join(', ') }) : m.build_done({ tag: info?.tag ?? unit }))
    } catch (e) {
      say(m.build_failed({ error: (e as Error).message }), 'bad')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <BusyButton className="btn" busy={busy} busyLabel={m.build_building()} onClick={() => setOpen(true)}>
        <Glyph name="package" size={15} />
        {m.build_rebuild()}
      </BusyButton>
      <Modal open={open} onClose={() => !busy && setOpen(false)} title={m.build_rebuildTitle({ name: slug(unit) })} busy={busy}>
        <p className="m-0">
          {m.build_runs()} <span className="rounded bg-sunken px-1.5 py-0.5 font-mono text-[12px]">systemctl restart {unit}</span>. {m.build_logHint()}
        </p>
        {users.length > 0 && (
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" className="mt-0.5" checked={restart} onChange={(e) => setRestart(e.target.checked)} />
            <span>
              {m.build_restartUsers({ n: users.length })} <span className="font-mono text-subtle">{users.map((u) => slug(u.unit)).join(', ')}</span>
            </span>
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)}>
            {m.common_cancel()}
          </button>
          <BusyButton className="btn primary" busy={busy} busyLabel={m.build_building()} onClick={() => void go()}>
            {m.build_rebuild()}
          </BusyButton>
        </div>
      </Modal>
    </>
  )
}
