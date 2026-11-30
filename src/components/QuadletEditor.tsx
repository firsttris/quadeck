import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '~/lib/api'
import { diffLines, hunks } from '~/lib/diff'
import { relative } from '~/lib/format'
import { m } from '~/paraglide/messages'
import { contentHash } from '~/shared/caddy'
import { getValues, lintQuadlet, parseIni, setValues } from '~/shared/ini'
import { type KeyDoc, QUADLET_KEYS, QUADLET_SECTION, SYSTEMD_KEYS } from '~/shared/quadlet-keys'
import { type Diagnostic, quadletType, quadletUnit, type RemovalPlan, type Revision, type ValidateResult } from '~/shared/quadlets'
import { BusyButton } from './Busy'
import { Glyph } from './Glyph'
import { Modal } from './Modal'
import { useToast } from './Toast'
import { useGuardedApi } from './Unlock'

export function DiffView({ before, after }: { before: string; after: string }) {
  const lines = useMemo(() => hunks(diffLines(before, after)), [before, after])
  if (!lines.length) return <p className="m-0 text-[13px] text-muted">{m.quadlets_editor_noChanges()}</p>
  return (
    <pre className="joblog !min-h-0" role="group" aria-label={m.quadlets_editor_changes()}>
      {lines.map((l, i) =>
        l === null ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: diff lines, in order
          <div key={i} className="text-subtle">
            ⋯
          </div>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: diff lines, in order
          <div key={i} className={l.op === '+' ? 'bg-ok-soft text-ok-fg' : l.op === '-' ? 'bg-bad-soft text-bad-fg' : 'text-muted'}>
            {l.op} {l.text || ' '}
          </div>
        ),
      )}
    </pre>
  )
}

export function Diagnostics({ items, onLine }: { items: Diagnostic[]; onLine?: (line: number) => void }) {
  if (!items.length) return null
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]" aria-label={m.quadlets_editor_hints()}>
      {items.map((d, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: derived from the text on every render, in order
        <li key={i} className={`flex items-start gap-2 ${d.severity === 'error' ? 'text-bad-fg' : 'text-warn-fg'}`}>
          <span className="font-mono text-[11px] uppercase">{d.severity === 'error' ? m.quadlets_editor_error() : m.quadlets_editor_hint()}</span>
          {d.line && onLine ? (
            <button type="button" className="font-mono underline" onClick={() => onLine(d.line!)}>
              {m.quadlets_editor_line({ n: d.line })}
            </button>
          ) : d.line ? (
            <span className="font-mono">{m.quadlets_editor_line({ n: d.line })}</span>
          ) : null}
          <span className="text-fg-2">{d.message}</span>
        </li>
      ))}
    </ul>
  )
}

export function Field({ section, k, doc, text, onChange }: { section: string; k: string; doc: KeyDoc; text: string; onChange: (t: string) => void }) {
  const values = getValues(text, section, k)
  const set = (vals: string[]) => onChange(setValues(text, section, k, vals))
  const id = `f-${section}-${k}`
  const input = (value: string, onValue: (v: string) => void, label: string) =>
    doc.options ? (
      <select id={label === k ? id : undefined} aria-label={label} className="field font-mono" value={value} onChange={(e) => onValue(e.target.value)}>
        {[...new Set([...doc.options, value])].map((o) => (
          <option key={o} value={o}>
            {o || '–'}
          </option>
        ))}
      </select>
    ) : (
      <input id={label === k ? id : undefined} aria-label={label} className="field font-mono" value={value} placeholder={doc.placeholder} onChange={(e) => onValue(e.target.value)} />
    )
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={doc.multi ? undefined : id} className="flex items-baseline gap-2 text-[12px]">
        <span className="font-mono font-medium text-fg">{k}</span>
        <span className="text-muted">{doc.help}</span>
      </label>
      {doc.multi ? (
        <div className="flex flex-col gap-1.5">
          {values.map((v, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: controlled inputs of a repeated key, the position is the identity
            <div key={i} className="flex gap-1.5">
              {input(v, (nv) => set(values.map((x, j) => (j === i ? nv : x))), `${k} ${i + 1}`)}
              <button type="button" className="btn sm" aria-label={m.quadlets_editor_removeEntry({ label: `${k} ${i + 1}` })} onClick={() => set(values.filter((_, j) => j !== i))}>
                <Glyph name="trash" size={13} />
              </button>
            </div>
          ))}
          <button type="button" className="btn sm self-start" onClick={() => set([...values, ''])}>
            <Glyph name="plus" size={13} /> {m.quadlets_editor_addEntry({ key: k })}
          </button>
        </div>
      ) : (
        input(values.at(-1) ?? '', (v) => set(v ? [v] : []), k)
      )}
    </div>
  )
}

/** Form over the same text: only form keys are shown; everything else stays as it is. */
function FormView({ name, text, onChange }: { name: string; text: string; onChange: (t: string) => void }) {
  const main = QUADLET_SECTION[quadletType(name)]
  const sections: [string, Record<string, KeyDoc>][] = [[main, QUADLET_KEYS[main]!], ...Object.entries(SYSTEMD_KEYS)]
  const shown = new Set(
    sections.flatMap(([s, keys]) =>
      Object.entries(keys)
        .filter(([, d]) => d.form)
        .map(([k]) => `${s}.${k}`),
    ),
  )
  const other = parseIni(text).filter((e) => e.kind === 'kv' && !shown.has(`${e.section}.${e.key}`))
  return (
    <div className="flex flex-col gap-5">
      {sections.map(([section, keys]) => (
        <FormSection key={section} section={section} keys={keys} text={text} onChange={onChange} />
      ))}
      {other.length > 0 && (
        <p className="m-0 text-[12px] text-muted">
          {m.quadlets_editor_otherEntries()} <span className="font-mono">{other.map((e) => `${e.key}`).join(', ')}</span>
        </p>
      )}
    </div>
  )
}

/** The fields everyone needs, per section; the rest of a section waits behind "More options" until set. */
const PRIMARY: Record<string, string[]> = {
  Container: ['Image', 'PublishPort', 'Volume', 'Environment'],
  Network: ['Subnet', 'Gateway'],
  Volume: ['Device', 'Type'],
  Pod: ['PublishPort'],
  Unit: ['Description'],
  Service: ['Restart'],
  Install: ['WantedBy'],
}

function FormSection({ section, keys, text, onChange }: { section: string; keys: Record<string, KeyDoc>; text: string; onChange: (t: string) => void }) {
  const all = Object.entries(keys).filter(([, d]) => d.form)
  // Which fields are in view is decided when the file opens, so a field never jumps away while typing.
  const [front] = useState(() => new Set(all.filter(([k]) => getValues(text, section, k).some((v) => v !== '') || PRIMARY[section]?.includes(k)).map(([k]) => k)))
  const shown = all.filter(([k]) => front.has(k))
  const more = all.filter(([k]) => !front.has(k))
  const [opened, setOpened] = useState(false)
  return (
    <fieldset className="m-0 grid grid-cols-1 gap-3 rounded-[10px] border border-edge p-4 2xl:grid-cols-2">
      <legend className="px-1 font-mono text-[13px] text-accent">[{section}]</legend>
      {shown.map(([k, d]) => (
        <Field key={k} section={section} k={k} doc={d} text={text} onChange={onChange} />
      ))}
      {more.length > 0 && (
        <details className="col-span-full" open={opened} onToggle={(e) => setOpened(e.currentTarget.open)}>
          <summary className="cursor-pointer py-1 text-[13px] font-medium text-subtle hover:text-fg">
            {m.quadlets_editor_moreOptions({ n: more.length })} <span className="font-mono text-[12px] text-muted">{more.map(([k]) => k).join(', ')}</span>
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-3 2xl:grid-cols-2">
            {more.map(([k, d]) => (
              <Field key={k} section={section} k={k} doc={d} text={text} onChange={onChange} />
            ))}
          </div>
        </details>
      )}
    </fieldset>
  )
}

export function TextView({
  text,
  onChange,
  jump,
  label,
  readOnly,
  height = 520,
}: {
  text: string
  onChange: (t: string) => void
  jump: number | null
  label?: string
  readOnly?: boolean
  height?: number
}) {
  const fileLabel = m.quadlets_editor_fileLabel()
  const ref = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const count = text.split('\n').length
  useEffect(() => {
    const ta = ref.current
    if (!ta || !jump) return
    const lines = ta.value.split('\n')
    const start = lines.slice(0, jump - 1).join('\n').length + (jump > 1 ? 1 : 0)
    ta.focus()
    ta.setSelectionRange(start, start + (lines[jump - 1]?.length ?? 0))
    ta.scrollTop = (jump - 4) * 19.5
  }, [jump])
  return (
    <div className="flex overflow-hidden rounded-[10px] border border-edge bg-bg font-mono text-[13px] leading-[19.5px] focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent">
      <div ref={gutter} aria-hidden className="select-none overflow-hidden border-r border-line px-2 py-2.5 text-right text-subtle" style={{ height }}>
        {Array.from({ length: count }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: line numbers
          <div key={i}>{i + 1}</div>
        ))}
      </div>
      <textarea
        ref={ref}
        aria-label={label ?? fileLabel}
        spellCheck={false}
        readOnly={readOnly}
        className="grow resize-none bg-transparent px-3 py-2.5 text-fg-2 outline-none"
        style={{ whiteSpace: 'pre', overflowWrap: 'normal', height }}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => {
          if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop
        }}
      />
    </div>
  )
}

export interface EditorProps {
  name: string
  initial: string
  isNew: boolean
  history: Revision[]
  readonly: boolean
  onSaved: () => void
  onDeleted: () => void
}

export function QuadletEditor({ name, initial, isNew, history, readonly, onSaved, onDeleted }: EditorProps) {
  const say = useToast()
  const guarded = useGuardedApi()
  const [text, setText] = useState(initial)
  const [mode, setMode] = useState<'form' | 'text'>('form')
  const [server, setServer] = useState<ValidateResult | null>(null)
  const edit = (t: string) => {
    setText(t)
    setServer(null)
  }
  const [checking, setChecking] = useState(false)
  const [review, setReview] = useState(false)
  const [restart, setRestart] = useState(true)
  const [saving, setSaving] = useState(false)
  const [jump, setJump] = useState<number | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [showGenerated, setShowGenerated] = useState(false)

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when another file or template opens
  useEffect(() => {
    setText(initial)
    setServer(null)
  }, [initial, name])

  const type = quadletType(name)
  const local = useMemo(() => lintQuadlet(text, type), [text, type])
  const dirty = text !== initial || isNew
  const diags = server ? server.diagnostics : local

  const validate = async () => {
    setChecking(true)
    try {
      const r = await api<ValidateResult>('/api/quadlets/validate', { body: { name, content: text } })
      setServer(r)
      return r
    } catch (e) {
      say((e as Error).message, 'bad')
      return null
    } finally {
      setChecking(false)
    }
  }

  const startSave = async () => {
    const r = await validate()
    if (r?.ok) setReview(true)
  }

  const save = async () => {
    setSaving(true)
    try {
      // the hash of what was loaded: a save from elsewhere in between gives 409 instead of being overwritten
      const r = await guarded<{ unit: string; restarted: boolean; warning?: string }>('/api/quadlets/file', {
        method: 'PUT',
        body: { name, content: text, restart, expected: contentHash(isNew ? '' : initial) },
      })
      if (!r) return
      setReview(false)
      if (r.warning) say(r.warning, 'bad')
      else say(m.quadlets_editor_saved({ name, unit: r.unit, restarted: String(!!r.restarted) }))
      onSaved()
    } catch (e) {
      say((e as Error).message, 'bad')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="panel flex min-w-0 flex-col gap-4 p-[18px]" aria-label={m.quadlets_editor_aria({ name })}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 grow">
          <h2 className="h2 truncate font-mono">{name}</h2>
          <div className="text-[12px] text-muted">
            {isNew ? m.quadlets_editor_isNew() : m.quadlets_editor_generates({ unit: quadletUnit(name) })}
            {dirty && !isNew && m.quadlets_editor_unsaved()}
          </div>
        </div>
        <div role="group" aria-label={m.quadlets_editor_view()} className="flex gap-1.5">
          <button type="button" className={`seg ${mode === 'form' ? 'on' : ''}`} aria-pressed={mode === 'form'} onClick={() => setMode('form')}>
            {m.quadlets_editor_form()}
          </button>
          <button type="button" className={`seg ${mode === 'text' ? 'on' : ''}`} aria-pressed={mode === 'text'} onClick={() => setMode('text')}>
            {m.quadlets_editor_text()}
          </button>
        </div>
      </div>

      {mode === 'form' ? <FormView name={name} text={text} onChange={edit} /> : <TextView text={text} jump={jump} onChange={edit} />}

      <Diagnostics
        items={diags}
        onLine={(l) => {
          setMode('text')
          setJump(null)
          setTimeout(() => setJump(l), 0)
        }}
      />
      {server?.ok && <p className="m-0 text-[13px] text-ok-fg">{m.quadlets_editor_checked({ unit: quadletUnit(name) })}</p>}
      {server?.generated && (
        <div>
          <button type="button" className="btn sm" aria-expanded={showGenerated} onClick={() => setShowGenerated((s) => !s)}>
            {m.quadlets_editor_generatedUnit({ shown: String(!!showGenerated) })}
          </button>
          {showGenerated && <pre className="joblog mt-2 !min-h-0">{server.generated}</pre>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        {!readonly && !isNew && (
          <button type="button" className="btn danger sm" onClick={() => setConfirmDelete(true)}>
            <Glyph name="trash" size={14} /> {m.common_delete()}
          </button>
        )}
        {history.length > 0 && (
          <button type="button" className="btn sm" onClick={() => setShowHistory(true)}>
            {m.quadlets_editor_history({ n: history.length })}
          </button>
        )}
        <span className="grow" />
        {dirty && !isNew && (
          <button type="button" className="btn sm" onClick={() => edit(initial)}>
            {m.quadlets_editor_discard()}
          </button>
        )}
        <button type="button" className="btn sm" onClick={validate} disabled={checking}>
          {checking ? m.quadlets_editor_checking() : m.quadlets_editor_check()}
        </button>
        {!readonly && (
          <button type="button" className="btn primary sm" disabled={!dirty || checking || local.some((d) => d.severity === 'error')} onClick={startSave}>
            {m.quadlets_editor_saveDots()}
          </button>
        )}
      </div>

      <Modal open={review} onClose={() => setReview(false)} title={m.quadlets_editor_saveTitle({ name })} wide>
        <DiffView before={isNew ? '' : initial} after={text} />
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={restart} onChange={(e) => setRestart(e.target.checked)} />
          {m.quadlets_editor_thenBefore({ isNew: String(!!isNew) })} <span className="font-mono">{quadletUnit(name)}</span> {m.quadlets_editor_thenAfter({ isNew: String(!!isNew) })}
        </label>
        <p className="m-0 text-[12px] text-muted">{m.quadlets_editor_saveNote()}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => setReview(false)}>
            {m.common_cancel()}
          </button>
          <button type="button" className="btn primary" disabled={saving} onClick={save}>
            {saving ? m.quadlets_editor_savingDots() : restart ? (isNew ? m.quadlets_editor_saveStart() : m.quadlets_editor_saveRestart()) : m.common_save()}
          </button>
        </div>
      </Modal>

      <HistoryDialog
        open={showHistory}
        name={name}
        history={history}
        current={text}
        onClose={() => setShowHistory(false)}
        onLoad={(content) => {
          setText(content)
          setServer(null)
          setShowHistory(false)
        }}
      />
      <RemoveQuadletDialog open={confirmDelete} name={name} onClose={() => setConfirmDelete(false)} onRemoved={onDeleted} />
    </section>
  )
}

/**
 * Delete a Quadlet: the unit is stopped, the file deleted (kept in the history).
 * For a .container the image and its named volumes can go too; host folders never.
 */
export function RemoveQuadletDialog({ open, name, onClose, onRemoved }: { open: boolean; name: string; onClose: () => void; onRemoved: () => void }) {
  const say = useToast()
  const guarded = useGuardedApi()
  const [plan, setPlan] = useState<RemovalPlan | null>(null)
  const [image, setImage] = useState(false)
  const [volumes, setVolumes] = useState(false)
  const [busy, setBusy] = useState(false)
  const unit = quadletUnit(name)
  const container = quadletType(name) === 'container'

  useEffect(() => {
    if (!open) return
    setPlan(null)
    setImage(false)
    setVolumes(false)
    if (!container) return
    let gone = false
    api<RemovalPlan>(`/api/quadlets/file?removal&name=${encodeURIComponent(name)}`, { method: 'GET' })
      .then((p) => !gone && setPlan(p))
      .catch(() => !gone && setPlan({ volumes: [], binds: [] }))
    return () => {
      gone = true
    }
  }, [open, name, container])

  const own = plan?.volumes.filter((v) => !v.shared) ?? []
  const remove = async () => {
    if (busy) return
    setBusy(true)
    try {
      const r = await guarded<{ warnings?: string[] }>('/api/quadlets/file', { method: 'DELETE', body: { name, image, volumes } })
      if (!r) return
      say(m.quadlets_editor_deleted({ name, unit }))
      for (const w of r.warnings ?? []) say(w, 'bad')
      onClose()
      onRemoved()
    } catch (e) {
      say((e as Error).message, 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={m.quadlets_editor_deleteTitle({ name })} busy={busy}>
      <p className="m-0">{m.quadlets_editor_deleteBody({ unit })}</p>
      {container && !plan && <p className="m-0 text-[13px] text-muted">{m.quadlets_remove_loading()}</p>}
      {plan?.image &&
        (plan.image.shared ? (
          <p className="m-0 text-[13px] text-muted">{m.quadlets_remove_imageShared({ name: plan.image.name })}</p>
        ) : (
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" className="mt-[3px]" checked={image} onChange={(e) => setImage(e.target.checked)} />
            <span>
              {m.quadlets_remove_image()}
              <span className="block font-mono text-[12px] break-all text-muted">{plan.image.name}</span>
            </span>
          </label>
        ))}
      {own.length > 0 && (
        <label className="flex items-start gap-2 text-[13px]">
          <input type="checkbox" className="mt-[3px]" checked={volumes} onChange={(e) => setVolumes(e.target.checked)} />
          <span>
            {m.quadlets_remove_volumes()}
            {own.map((v) => (
              <span key={v.name} className="block font-mono text-[12px] break-all text-muted">
                {v.name}
                {v.file && ` (${m.quadlets_remove_volumeFile({ file: v.file })})`}
              </span>
            ))}
            {volumes && <span className="mt-1 block text-bad-fg">{m.quadlets_remove_volumesWarn()}</span>}
          </span>
        </label>
      )}
      {plan?.volumes
        .filter((v) => v.shared)
        .map((v) => (
          <p key={v.name} className="m-0 text-[13px] text-muted">
            {m.quadlets_remove_volumeShared({ name: v.name })}
          </p>
        ))}
      {!!plan?.binds.length && (
        <div className="text-[13px] text-muted">
          {m.quadlets_remove_binds()}
          {plan.binds.map((b) => (
            <span key={b} className="block font-mono text-[12px] break-all">
              {b}
            </span>
          ))}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn" disabled={busy} onClick={onClose} autoFocus>
          {m.common_cancel()}
        </button>
        <BusyButton className="btn danger" busy={busy} busyLabel={m.common_deleting()} disabled={container && !plan} onClick={() => void remove()}>
          {m.common_delete()}
        </BusyButton>
      </div>
    </Modal>
  )
}

export function HistoryDialog({
  open,
  name,
  history,
  current,
  onClose,
  onLoad,
  url = (id) => `/api/quadlets/revision?name=${encodeURIComponent(name)}&id=${id}`,
}: {
  open: boolean
  name: string
  history: Revision[]
  current: string
  onClose: () => void
  onLoad: (c: string) => void
  url?: (id: string) => string
}) {
  const [sel, setSel] = useState<Revision | null>(null)
  const [content, setContent] = useState<string | null>(null)
  useEffect(() => {
    setSel(open ? (history[1] ?? history[0] ?? null) : null)
  }, [open, history])
  // biome-ignore lint/correctness/useExhaustiveDependencies: load when the selection or the file changes; url is a new function on every render
  useEffect(() => {
    setContent(null)
    if (!sel) return
    fetch(url(sel.id))
      .then((r) => r.json())
      .then((d: { content?: string }) => setContent(d.content ?? ''))
      .catch(() => setContent(''))
  }, [sel, name])
  return (
    <Modal open={open} onClose={onClose} title={m.quadlets_history_title({ name })} wide>
      <div className="flex flex-wrap gap-1.5" role="listbox" aria-label={m.quadlets_history_versions()}>
        {history.map((h) => (
          <button key={h.id} type="button" role="option" aria-selected={sel?.id === h.id} className={`seg ${sel?.id === h.id ? 'on' : ''}`} onClick={() => setSel(h)} title={h.message}>
            <span suppressHydrationWarning>{relative(h.date)}</span>
            <span className="opacity-60">{h.message}</span>
          </button>
        ))}
      </div>
      {sel && content !== null && (
        <>
          <p className="m-0 text-[12px] text-muted">{m.quadlets_history_diffNote()}</p>
          <DiffView before={content} after={current} />
        </>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn" onClick={onClose}>
          {m.common_close()}
        </button>
        <button type="button" className="btn primary" disabled={content === null} onClick={() => content !== null && onLoad(content)}>
          {m.quadlets_history_load()}
        </button>
      </div>
    </Modal>
  )
}
