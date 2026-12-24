import { useEffect, useState } from 'react'
import { pickMsg } from '~/i18n'
import { api } from '~/lib/api'
import { bytes, relative } from '~/lib/format'
import { m } from '~/paraglide/messages'
import type { BackupClient } from '~/shared/backup'
import { type ClientInventory, inventoryHints, inventoryListing } from '~/shared/backup-agent'
import { CLIENT_PRESETS, type ClientPlan, type ClientPreset, clientCalendar, parseClientPlan, recommendedClientPlan, ruleKind, ruleProblem } from '~/shared/backup-client'
import { localeOf } from '~/shared/i18n'
import { BusyButton } from './Busy'
import { FolderPickerDialog } from './FolderPicker'
import { Modal } from './Modal'
import { RetentionPicker } from './Retention'

const presetLabel = (p: ClientPreset) =>
  pickMsg(
    {
      caches: m.backup_cpreset_caches,
      trash: m.backup_cpreset_trash,
      dev: m.backup_cpreset_dev,
      temp: m.backup_cpreset_temp,
      downloads: m.backup_cpreset_downloads,
      vms: m.backup_cpreset_vms,
      games: m.backup_cpreset_games,
      nobackup: m.backup_cpreset_nobackup,
    },
    p,
  )

/** A mark from a client's scan: the preset that leaves it out, or a git project. */
const markLabel = (k: string) => (k === 'git' ? m.backup_mark_git() : (CLIENT_PRESETS as string[]).includes(k) ? presetLabel(k as ClientPreset) : k)

const EDITOR_TABS = ['what', 'when'] as const
type EditorTab = (typeof EDITOR_TABS)[number]
const editorTabLabel = (t: EditorTab) => pickMsg({ what: m.backup_setup_what, when: m.backup_wizard_stepWhen }, t)

/** Standard folders in the home: the name in both languages (the script finds either, or the XDG folder). */
const STANDARD_FOLDERS = [
  { de: 'Dokumente', en: 'Documents' },
  { de: 'Bilder', en: 'Pictures' },
  { de: 'Musik', en: 'Music' },
  { de: 'Videos', en: 'Videos' },
  { de: 'Schreibtisch', en: 'Desktop' },
]
const OTHER_FOLDERS = ['~/.ssh', '~/.config']
const RULE_EXAMPLES = ['*.iso', '*.mkv', '**/.git', '**/build', '~/Videos']

const ruleKindLabel = (k: ReturnType<typeof ruleKind>) => pickMsg({ type: m.backup_cwiz_kind_type, pattern: m.backup_cwiz_kind_pattern, path: m.backup_cwiz_kind_path }, k)

/**
 * A client's plan: what (with the exclusions) and when (schedule, retention, warning). Saved in
 * Quadeck; the computer takes it within about 10 minutes (its agent timer) or before its next
 * backup. A client without a plan starts from the recommended one.
 */
export function ClientEditor({ client: c, onSave, onClose }: { client: BackupClient; onSave: (name: string, plan: ClientPlan, warnDays: number | null) => Promise<boolean>; onClose: () => void }) {
  const name = c.name
  const de = localeOf().startsWith('de')
  const [tab, setTab] = useState<EditorTab>('what')
  const [plan, setPlan] = useState<ClientPlan>(() => (c.plan ? structuredClone(c.plan) : recommendedClientPlan(de)))
  const [folder, setFolder] = useState('')
  const [rule, setRule] = useState('')
  const [ruleError, setRuleError] = useState(false)
  const [warn, setWarn] = useState(c.warnDays !== undefined)
  const [days, setDays] = useState(c.warnDays ?? 3)
  const [inventory, setInventory] = useState<ClientInventory | null>(null)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (p: Partial<ClientPlan>) => setPlan({ ...plan, ...p })

  // The folders the device last reported, for the folder browser and the hints.
  const scannedAt = c.scannedAt
  useEffect(() => {
    if (!scannedAt) return
    let stale = false
    api<ClientInventory | null>(`/api/backup?inventory=${encodeURIComponent(name)}`, { method: 'GET' })
      .then((inv) => !stale && setInventory(inv))
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [name, scannedAt])
  const hints = inventory ? inventoryHints(inventory, plan).filter((h) => h.bytes > 0) : []

  const save = async () => {
    const p = parseClientPlan(plan).error
    if (p) {
      setTab('what')
      return setError(p)
    }
    setError('')
    setBusy(true)
    try {
      if (await onSave(name, plan, warn ? days : null)) onClose()
    } finally {
      setBusy(false)
    }
  }

  const toggleStandard = (f: { de: string; en: string }, on: boolean) => {
    const both = [`~/${f.de}`, `~/${f.en}`]
    set({ folders: on ? [...plan.folders, `~/${de ? f.de : f.en}`] : plan.folders.filter((x) => !both.includes(x)) })
  }
  const toggleFolder = (f: string, on: boolean) => set({ folders: on ? [...plan.folders.filter((x) => x !== f), f] : plan.folders.filter((x) => x !== f) })
  const addRule = (r: string) => {
    const v = r.trim()
    if (ruleProblem(v)) return setRuleError(true)
    setRuleError(false)
    if (!plan.exclude.patterns.includes(v)) set({ exclude: { ...plan.exclude, patterns: [...plan.exclude.patterns, v] } })
    setRule('')
  }
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-[12.5px] ${on ? 'border-accent bg-accent/14 text-accent-soft' : 'border-rim bg-sunken text-subtle hover:text-fg'}`

  return (
    <Modal open wide title={name} onClose={onClose} busy={busy}>
      {!c.plan && <p className="m-0 text-[13px] text-muted">{m.backup_editor_fromRecommended()}</p>}
      <div role="tablist" aria-label={m.backup_clients_plan()} className="flex flex-wrap gap-1.5">
        {EDITOR_TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`seg ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
            {editorTabLabel(t)}
          </button>
        ))}
      </div>

      <div className="flex min-h-[380px] flex-col gap-4">
        {tab === 'what' && (
          <>
            <section className="flex flex-col gap-2.5" aria-label={m.backup_client_what()}>
              <h3 className="label-caps m-0 font-normal">{m.backup_cwiz_what()}</h3>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={m.backup_cwiz_quick()}>
                {STANDARD_FOLDERS.map((f) => {
                  const on = plan.folders.includes(`~/${f.de}`) || plan.folders.includes(`~/${f.en}`)
                  return (
                    <button key={f.en} type="button" aria-pressed={on} className={chip(on)} onClick={() => toggleStandard(f, !on)}>
                      {on && '✓ '}
                      {de ? f.de : f.en}
                    </button>
                  )
                })}
                {OTHER_FOLDERS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={plan.folders.includes(f)}
                    className={`${chip(plan.folders.includes(f))} font-mono`}
                    onClick={() => toggleFolder(f, !plan.folders.includes(f))}
                  >
                    {plan.folders.includes(f) && '✓ '}
                    {f}
                  </button>
                ))}
                <button type="button" aria-pressed={plan.folders.includes('~')} className={chip(plan.folders.includes('~'))} onClick={() => toggleFolder('~', !plan.folders.includes('~'))}>
                  {plan.folders.includes('~') && '✓ '}
                  {m.backup_cwiz_wholeHome()}
                </button>
              </div>
              <p className="m-0 text-[12px] text-muted">{m.backup_cwiz_xdgHint()}</p>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label={m.backup_client_what()}>
                {plan.folders.map((f) => (
                  <li key={f} className="flex items-center gap-2 rounded-lg border border-edge bg-sunken px-2.5 py-1.5 text-[13px]">
                    <span className="grow font-mono">{f}</span>
                    <button
                      type="button"
                      className="text-muted hover:text-fg"
                      aria-label={m.backup_client_removeFolder({ folder: f })}
                      onClick={() => set({ folders: plan.folders.filter((x) => x !== f) })}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  const v = folder.trim().replace(/\/+$/, '')
                  if (v && !plan.folders.includes(v)) set({ folders: [...plan.folders, v] })
                  setFolder('')
                }}
              >
                <input
                  className="field font-mono"
                  value={folder}
                  placeholder={m.backup_clients_folderPlaceholder()}
                  aria-label={m.backup_setup_addFolder()}
                  onChange={(e) => setFolder(e.target.value)}
                />
                <button type="submit" className="btn" disabled={!folder.trim()}>
                  {m.backup_setup_add()}
                </button>
              </form>
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted" data-testid="client-folders-source">
                {inventory ? (
                  <>
                    <button type="button" className="btn sm" onClick={() => setPicking(true)}>
                      {m.backup_cwiz_browse()}
                    </button>
                    <span suppressHydrationWarning>{m.backup_cwiz_scanned({ when: relative(inventory.at) })}</span>
                  </>
                ) : (
                  <span>{c.agent ? m.backup_cwiz_noScan() : m.backup_cwiz_oldScript()}</span>
                )}
              </div>
            </section>

            <section className="flex flex-col gap-2.5" aria-label={m.backup_setup_excludes()}>
              <h3 className="label-caps m-0 font-normal">{m.backup_setup_excludes()}</h3>
              {hints.map((h) => (
                <p key={h.preset} className="m-0 flex flex-wrap items-center gap-2 rounded-lg border border-edge bg-sunken px-2.5 py-1.5 text-[12.5px]" data-testid="client-hint">
                  <span className="grow">
                    {m.backup_cwiz_hint({ what: presetLabel(h.preset), size: bytes(h.bytes) })}
                    <span className="ml-1.5 font-mono text-muted">
                      {h.paths.slice(0, 2).join(', ')}
                      {h.paths.length > 2 ? ' …' : ''}
                    </span>
                  </span>
                  {h.on ? (
                    <span className="text-ok-fg">{m.backup_cwiz_hintOn()}</span>
                  ) : (
                    <button type="button" className="btn sm" onClick={() => set({ exclude: { ...plan.exclude, presets: [...plan.exclude.presets, h.preset] } })}>
                      {m.backup_cwiz_hintAdd()}
                    </button>
                  )}
                </p>
              ))}
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={m.backup_cwiz_presets()}>
                {CLIENT_PRESETS.map((p) => {
                  const on = plan.exclude.presets.includes(p)
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={on}
                      className={chip(on)}
                      onClick={() => set({ exclude: { ...plan.exclude, presets: on ? plan.exclude.presets.filter((x) => x !== p) : [...plan.exclude.presets, p] } })}
                    >
                      {on && '✓ '}
                      {presetLabel(p)}
                    </button>
                  )
                })}
              </div>
              <span className="text-[13px]">{m.backup_cwiz_own()}</span>
              {plan.exclude.patterns.length > 0 && (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label={m.backup_cwiz_own()}>
                  {plan.exclude.patterns.map((r) => (
                    <li key={r} className="flex items-center gap-2 rounded-lg border border-edge bg-sunken px-2.5 py-1.5 text-[13px]">
                      <span className="font-mono">{r}</span>
                      <span className="chip">{ruleKindLabel(ruleKind(r))}</span>
                      <span className="grow" />
                      <button
                        type="button"
                        className="text-muted hover:text-fg"
                        aria-label={m.backup_cwiz_removeRule({ rule: r })}
                        onClick={() => set({ exclude: { ...plan.exclude, patterns: plan.exclude.patterns.filter((x) => x !== r) } })}
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  addRule(rule)
                }}
              >
                <input
                  className={`field font-mono ${ruleError ? 'border-bad!' : ''}`}
                  value={rule}
                  placeholder={m.backup_cwiz_rulePlaceholder()}
                  aria-label={m.backup_cwiz_addRule()}
                  aria-invalid={ruleError || undefined}
                  onChange={(e) => {
                    setRule(e.target.value)
                    setRuleError(false)
                  }}
                />
                <button type="submit" className="btn" disabled={!rule.trim()}>
                  {m.backup_setup_add()}
                </button>
              </form>
              {ruleError && <p className="m-0 text-[12px] text-bad-fg">{m.backup_cwiz_ruleInvalid()}</p>}
              <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
                {m.backup_cwiz_examples()}
                {RULE_EXAMPLES.filter((x) => !plan.exclude.patterns.includes(x)).map((x) => (
                  <button
                    key={x}
                    type="button"
                    className="rounded-[5px] bg-raised px-1.5 py-0.5 font-mono text-subtle hover:text-fg"
                    aria-label={m.backup_cwiz_addExample({ rule: x })}
                    onClick={() => addRule(x)}
                  >
                    + {x}
                  </button>
                ))}
              </div>
              <p className="m-0 text-[12px] text-muted">{m.backup_setup_patternsHelp()}</p>
              <label className="flex flex-wrap items-center gap-2 text-[13px]">
                <input type="checkbox" checked={!!plan.exclude.maxSizeGB} onChange={(e) => set({ exclude: { ...plan.exclude, maxSizeGB: e.target.checked ? 2 : undefined } })} />
                {m.backup_setup_maxSizeBefore()}
                <input
                  className="field !w-[64px] !py-1"
                  type="number"
                  min={1}
                  aria-label={m.backup_setup_maxSizeLabel()}
                  disabled={!plan.exclude.maxSizeGB}
                  value={plan.exclude.maxSizeGB ?? 2}
                  onChange={(e) => set({ exclude: { ...plan.exclude, maxSizeGB: Math.max(1, Number(e.target.value) || 1) } })}
                />
                {m.backup_setup_maxSizeAfter()}
              </label>
              <p className="m-0 text-[12px] text-muted">
                {m.backup_cwiz_checkHint()} <code className="font-mono text-subtle">quadeck-backup check</code>
              </p>
            </section>
          </>
        )}

        {tab === 'when' && (
          <>
            <section className="flex flex-col gap-2.5 rounded-[10px] border border-rim p-3.5" aria-label={m.backup_setup_when()}>
              <h3 className="m-0 text-[14px] font-semibold">{m.backup_setup_when()}</h3>
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={m.backup_wizard_every()}>
                  {(['hourly', '6h', 'daily', 'weekly'] as const).map((e) => (
                    <button
                      key={e}
                      type="button"
                      role="radio"
                      aria-checked={plan.schedule.every === e}
                      className={`btn ${plan.schedule.every === e ? 'border-accent! bg-accent/14! text-accent-soft' : ''}`}
                      onClick={() => set({ schedule: { ...plan.schedule, every: e } })}
                    >
                      {pickMsg({ hourly: m.backup_client_hourly, '6h': m.backup_setup_6h, daily: m.backup_setup_daily, weekly: m.backup_setup_weekly }, e)}
                    </button>
                  ))}
                </div>
                <label className="flex flex-col gap-1.5 text-[13px]">
                  {m.backup_setup_time()}
                  <input className="field w-[110px]" type="time" value={plan.schedule.time} onChange={(e) => e.target.value && set({ schedule: { ...plan.schedule, time: e.target.value } })} />
                </label>
              </div>
              <p className="m-0 text-[12px] text-muted">{m.backup_client_persistent({ calendar: clientCalendar(plan.schedule) })}</p>
            </section>
            <section className="flex flex-col gap-2.5 rounded-[10px] border border-rim p-3.5" aria-label={m.backup_wizard_retention()}>
              <h3 className="m-0 text-[14px] font-semibold">{m.backup_wizard_retention()}</h3>
              <RetentionPicker keep={plan.keep} onChange={(keep) => set({ keep })} />
            </section>
            <section className="flex flex-col gap-2.5 rounded-[10px] border border-rim p-3.5" aria-label={m.backup_cwiz_missing()}>
              <h3 className="m-0 text-[14px] font-semibold">{m.backup_cwiz_missing()}</h3>
              <WarnInput
                warn={warn}
                days={days}
                onChange={(w, d) => {
                  setWarn(w)
                  setDays(d)
                }}
              />
              <label className="flex items-center gap-2.5 text-[13px]">
                <input type="checkbox" checked={plan.active} onChange={(e) => set({ active: e.target.checked })} />
                {m.backup_client_active()}
              </label>
            </section>
          </>
        )}
      </div>

      {error && (
        <p role="alert" className="m-0 text-[13px] text-bad-fg">
          {error}
        </p>
      )}
      <p className="m-0 text-[12px] text-muted">{m.backup_editor_arrives()}</p>
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          {m.common_cancel()}
        </button>
        <BusyButton className="btn primary" busy={busy} busyLabel={m.common_saving()} disabled={busy} onClick={() => void save()}>
          {m.common_save()}
        </BusyButton>
      </div>
      {picking && inventory && (
        <FolderPickerDialog
          title={m.backup_cwiz_browseTitle({ name })}
          root="~"
          source={async (p) => inventoryListing(inventory, p)}
          markLabel={markLabel}
          note={m.backup_cwiz_scanned({ when: relative(inventory.at) })}
          onClose={() => setPicking(false)}
          onPick={(f) => {
            if (!plan.folders.includes(f)) set({ folders: [...plan.folders, f] })
            setPicking(false)
          }}
        />
      )}
    </Modal>
  )
}

export function WarnInput({ warn, days, onChange }: { warn: boolean; days: number; onChange: (warn: boolean, days: number) => void }) {
  return (
    <label className="flex flex-wrap items-center gap-2 text-[13px]">
      <input type="checkbox" checked={warn} onChange={(e) => onChange(e.target.checked, days)} />
      {m.backup_clients_warnBefore()}
      <input
        className="field !w-[64px] !py-1"
        type="number"
        min={1}
        max={60}
        aria-label={m.backup_clients_warn()}
        disabled={!warn}
        value={days}
        onChange={(e) => onChange(warn, Math.min(60, Math.max(1, Math.round(Number(e.target.value) || 1))))}
      />
      {m.backup_clients_warnAfter()}
    </label>
  )
}
