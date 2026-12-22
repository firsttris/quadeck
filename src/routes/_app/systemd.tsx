import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useActions } from '~/components/Actions'
import { PageHeader } from '~/components/PageHeader'
import { Diagnostics, TextView } from '~/components/QuadletEditor'
import { useToast } from '~/components/Toast'
import { UnitForm } from '~/components/UnitConfig'
import { useGuardedApi } from '~/components/Unlock'
import { api } from '~/lib/api'
import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import { EDITABLE_UNIT, lintUnit, NEW_UNIT, UNIT_DIR, UNIT_TEMPLATES, type UnitValidateResult, type UnitWriteResult } from '~/shared/unit-files'

export const Route = createFileRoute('/_app/systemd')({
  validateSearch: (s: Record<string, unknown>): { unit?: string; new?: boolean } => ({
    unit: typeof s.unit === 'string' && EDITABLE_UNIT.test(s.unit) ? s.unit : undefined,
    new: s.new === true || s.new === 'true' || s.new === 1 ? true : undefined,
  }),
  // A unit is edited on its service page now; without a unit there is nothing to show here.
  beforeLoad: ({ search }) => {
    if (search.unit) throw redirect({ to: '/units/$name', params: { name: search.unit.replace(/\.service$/, '') }, search: { tab: 'config' } })
    if (!search.new) throw redirect({ to: '/units' })
  },
  head: () => ({ meta: [{ title: msg(m.page_title_editUnit) }] }),
  component: SystemdPage,
})

function SystemdPage() {
  return <NewUnit />
}

function NewUnit() {
  const navigate = useNavigate()
  const say = useToast()
  const guarded = useGuardedApi()
  const { readonly } = useActions()
  const [name, setName] = useState('')
  const [template, setTemplate] = useState(UNIT_TEMPLATES[0]!.id)
  const [text, setText] = useState(UNIT_TEMPLATES[0]!.content(m.systemd_create_defaultName()))
  const [touched, setTouched] = useState(false)
  const [mode, setMode] = useState<'form' | 'text'>('text')
  const [enable, setEnable] = useState(true)
  const [server, setServer] = useState<UnitValidateResult | null>(null)
  const [busy, setBusy] = useState(false)
  const unit = name && !/\.\w+$/.test(name) ? `${name}.service` : name
  const validName = NEW_UNIT.test(unit)
  const local = useMemo(() => lintUnit(text, 'fragment'), [text])
  const diags = server ? server.diagnostics : local

  const pick = (id: string) => {
    const tpl = UNIT_TEMPLATES.find((x) => x.id === id)!
    setTemplate(id)
    setText(tpl.content(unit.replace(/\.\w+$/, '') || m.systemd_create_defaultName()))
    setTouched(false)
    setServer(null)
  }
  // The template follows the name until the text is edited.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refill the template text when the language changes, too
  useEffect(() => {
    if (!touched) setText(UNIT_TEMPLATES.find((x) => x.id === template)!.content(unit.replace(/\.\w+$/, '') || m.systemd_create_defaultName()))
  }, [unit, template, touched, m.systemd_create_defaultName()])

  const create = async () => {
    setBusy(true)
    try {
      const check = await api<UnitValidateResult>('/api/systemd', { body: { validate: { unit, path: `${UNIT_DIR}/${unit}`, content: text } } })
      setServer(check)
      if (!check.ok) return
      const r = await guarded<UnitWriteResult>('/api/systemd', { body: { create: { unit, content: text, enable } } })
      if (!r) return
      if (r.warning) say(r.warning, 'bad')
      else say(m.systemd_create_created({ unit, started: String(!!r.restarted) }))
      void navigate({ to: '/units/$name', params: { name: unit.replace(/\.service$/, '') }, search: { tab: 'config' } })
    } catch (e) {
      say((e as Error).message, 'bad')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader sub title={m.systemd_create_title()} subtitle={m.systemd_create_subtitle({ dir: UNIT_DIR })}>
        <Link to="/units" className="btn sm">
          {m.systemd_unit_backToUnits()}
        </Link>
      </PageHeader>
      <section className="panel flex flex-col gap-4 p-[18px]" aria-label={m.systemd_create_title()}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
            {m.systemd_create_name()}
            <input className="field w-[280px] font-mono" value={name} placeholder={msg(m.systemd_placeholder_unitName)} onChange={(e) => setName(e.target.value.trim())} autoFocus />
          </label>
          {name && !validName && <span className="pb-2 text-[12px] text-bad-fg">{m.systemd_create_invalidName()}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
          {m.systemd_create_template()}
          {UNIT_TEMPLATES.map((x) => (
            <button key={x.id} type="button" className={`seg ${template === x.id ? 'on' : ''}`} aria-pressed={template === x.id} onClick={() => pick(x.id)}>
              {x.label}
            </button>
          ))}
          <span className="grow" />
          <div role="group" aria-label={m.quadlets_editor_view()} className="flex gap-1.5">
            <button type="button" className={`seg ${mode === 'form' ? 'on' : ''}`} aria-pressed={mode === 'form'} onClick={() => setMode('form')}>
              {m.quadlets_editor_form()}
            </button>
            <button type="button" className={`seg ${mode === 'text' ? 'on' : ''}`} aria-pressed={mode === 'text'} onClick={() => setMode('text')}>
              {m.quadlets_editor_text()}
            </button>
          </div>
        </div>
        {mode === 'form' ? (
          <UnitForm
            unit={unit || 'x.service'}
            text={text}
            base=""
            onChange={(v) => {
              setText(v)
              setTouched(true)
              setServer(null)
            }}
          />
        ) : (
          <TextView
            text={text}
            jump={null}
            label={m.systemd_create_contentLabel()}
            height={420}
            onChange={(v) => {
              setText(v)
              setTouched(true)
              setServer(null)
            }}
          />
        )}
        <Diagnostics items={diags} />
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={enable} onChange={(e) => setEnable(e.target.checked)} />
            {m.systemd_create_enable()}
          </label>
          <span className="grow" />
          {!readonly && (
            <button type="button" className="btn primary" disabled={!validName || busy || local.some((x) => x.severity === 'error')} onClick={() => void create()}>
              {busy ? m.systemd_create_creating() : m.common_create()}
            </button>
          )}
        </div>
      </section>
    </>
  )
}
