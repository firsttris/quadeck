import { memo, useEffect, useRef, useState } from 'react'
import { pickMsg } from '~/i18n'
import { clock } from '~/lib/format'
import { useLiveState } from '~/lib/live'
import { m } from '~/paraglide/messages'
import type { JournalEntry } from '~/shared/types'

// Labels come from t.journal.prio.
export const PRIOS = [
  ['all', undefined],
  ['err', 3],
  ['warning', 4],
] as const
export type Prio = (typeof PRIOS)[number][0]
const MAX_LINES = 1000
const RETRY_MIN_MS = 5_000
const RETRY_MAX_MS = 60_000

type Line = JournalEntry & { fresh?: boolean; id: number }

function lineClass(p: number) {
  return p <= 3 ? 'err' : p === 4 ? 'warning' : ''
}

/**
 * The journal as it is written, for all units or one. With onUnit, quick chips for failed and
 * container units choose the unit (the Journal page); without, the unit is fixed (a service's log).
 */
export function LiveJournal({ unit, prio = 'all', onUnit, onPrio }: { unit?: string; prio?: Prio; onUnit?: (unit: string | undefined) => void; onPrio: (prio: Prio) => void }) {
  const { snapshot } = useLiveState()
  const [lines, setLines] = useState<Line[]>([])
  const [live, setLive] = useState(true)
  const [status, setStatus] = useState<'connecting' | 'live' | 'paused' | 'error'>('connecting')
  const [query, setQuery] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const seq = useRef(0)
  const [attempt, setAttempt] = useState(0)
  // What a reconnect of the same view must not show twice, and how long to wait before the next try.
  const view = useRef('')
  const seen = useRef(new Set<string>())
  const delay = useRef(RETRY_MIN_MS)

  // biome-ignore lint/correctness/useExhaustiveDependencies: connect again only when the filter or the follow switch changes
  useEffect(() => {
    if (!live) {
      setStatus('paused')
      return
    }
    // A new unit/priority filter starts empty; a reconnect or "follow" again keeps what is shown.
    const key = `${unit ?? ''}|${prio}`
    if (view.current !== key) {
      view.current = key
      seen.current.clear()
      delay.current = RETRY_MIN_MS
      setLines([])
    }
    setStatus('connecting')
    const q = new URLSearchParams()
    if (unit) q.set('unit', unit)
    const p = PRIOS.find(([k]) => k === prio)?.[1]
    if (p !== undefined) q.set('priority', String(p))
    const es = new EventSource(`/api/journal?${q}`)
    let initial = true
    const settle = setTimeout(() => (initial = false), 1500)
    es.addEventListener('open', () => {
      setStatus('live')
      delay.current = RETRY_MIN_MS
    })
    // The backlog arrives as hundreds of events in a row: collect them and render once per frame.
    let pending: Line[] = []
    let frame: number | undefined
    const flush = () => {
      frame = undefined
      const add = pending
      pending = []
      setLines((l) => [...l, ...add].slice(-MAX_LINES))
    }
    es.addEventListener('entry', (e) => {
      const entry = JSON.parse((e as MessageEvent).data) as JournalEntry
      if (entry.cursor) {
        if (seen.current.has(entry.cursor)) return // replayed after a reconnect
        seen.current.add(entry.cursor)
        if (seen.current.size > 4 * MAX_LINES) seen.current = new Set([...seen.current].slice(-2 * MAX_LINES))
      }
      pending.push({ ...entry, fresh: !initial, id: seq.current++ })
      if (pending.length > MAX_LINES) pending = pending.slice(-MAX_LINES)
      frame ??= requestAnimationFrame(flush)
    })
    // EventSource would reconnect on its own and replay the backlog (duplicates):
    // close instead and start a fresh stream after a pause that grows while it keeps failing.
    let retry: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      es.close()
      setStatus('error')
      retry = setTimeout(() => setAttempt((a) => a + 1), delay.current)
      delay.current = Math.min(RETRY_MAX_MS, delay.current * 2)
    }
    es.addEventListener('end', stop)
    es.addEventListener('error', stop)
    return () => {
      clearTimeout(settle)
      clearTimeout(retry)
      if (frame !== undefined) cancelAnimationFrame(frame)
      es.close()
    }
  }, [unit, prio, live, attempt])

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll down when new lines arrive
  useEffect(() => {
    const el = box.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [lines])

  // Units worth a quick filter chip: failed ones and container units.
  const chips = [...new Set([...snapshot.units.filter((u) => u.active === 'failed').map((u) => u.name), ...snapshot.containers.map((c) => c.unit).filter((x): x is string => !!x)])].slice(0, 8)
  if (unit && !chips.includes(unit)) chips.unshift(unit)
  const shown = query ? lines.filter((l) => l.message.toLowerCase().includes(query.toLowerCase()) || l.unit.toLowerCase().includes(query.toLowerCase())) : lines

  return (
    <>
      <div className="flex flex-wrap items-center gap-[10px]">
        {onUnit && (
          <>
            <div role="group" aria-label={m.journal_unitGroup()} className="chiprow">
              <button type="button" className="seg" aria-pressed={!unit} onClick={() => onUnit(undefined)}>
                {m.journal_allUnits()}
              </button>
              {chips.map((u) => (
                <button key={u} type="button" className="seg" aria-pressed={unit === u} onClick={() => onUnit(u)}>
                  {u.replace(/\.service$/, '')}
                </button>
              ))}
            </div>
            <span className="hidden h-[22px] w-px bg-rim sm:block" />
          </>
        )}
        <div role="group" aria-label={m.journal_prioGroup()} className="flex gap-1.5 max-sm:w-full">
          {PRIOS.map(([k]) => (
            <button key={k} type="button" className="seg" aria-pressed={prio === k} onClick={() => onPrio(k)}>
              {pickMsg({ all: m.journal_prio_all, err: m.journal_prio_err, warning: m.journal_prio_warning }, k)}
            </button>
          ))}
        </div>
        <span className="grow max-sm:hidden" />
        <label className="sr-only" htmlFor="jsearch">
          {m.journal_fullText()}
        </label>
        <input
          id="jsearch"
          type="search"
          autoComplete="off"
          spellCheck="false"
          className="field min-w-0 !py-1.5 text-[13px] max-sm:flex-1 sm:!w-48"
          placeholder={m.journal_search()}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className={`live ${status === 'live' ? '' : 'off'}`}>
          {pickMsg({ live: m.journal_status_live, paused: m.journal_status_paused, error: m.journal_status_error, connecting: m.journal_status_connecting }, status)}
        </span>
        <button type="button" className="btn sm" onClick={() => setLive(!live)}>
          {live ? m.journal_pause() : m.journal_follow()}
        </button>
      </div>
      <div
        ref={box}
        className="panel h-0 min-h-[300px] grow overflow-auto py-2"
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
        data-testid="journal"
        role="log"
        aria-label={m.shell_nav_journal()}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling log is reached with the keyboard to scroll it
        tabIndex={0}
      >
        {shown.length === 0 && <p className="m-0 px-4 py-2 text-[13px] text-muted">{status === 'connecting' ? m.journal_loading() : m.journal_empty()}</p>}
        {shown.map((l) => (
          <JournalLine key={l.id} line={l} />
        ))}
      </div>
    </>
  )
}

/** Lines never change once shown: only new ones render. */
const JournalLine = memo(function JournalLine({ line: l }: { line: Line }) {
  return (
    <div className={`jl ${lineClass(l.priority)} ${l.fresh ? 'new' : ''}`}>
      <span className="text-faint">{clock(l.ts)}</span>
      <span className="truncate text-accent">{l.unit}</span>
      <span className="m break-words whitespace-pre-wrap">{l.message}</span>
    </div>
  )
})
