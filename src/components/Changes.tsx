import { useEffect, useState } from 'react'
import { api } from '~/lib/api'
import { dateTime } from '~/lib/format'
import { useLiveState } from '~/lib/live'
import { m } from '~/paraglide/messages'
import { actionLabel, type ChangeEntry } from '~/shared/changes'

const PAGE = 100

/** Settings › Changes: what was done on the server through Quadeck, by whom and when. */
export function Changes() {
  const { snapshot } = useLiveState()
  const [list, setList] = useState<ChangeEntry[]>()
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  useEffect(() => {
    api<{ changes: ChangeEntry[] }>('/api/changes', { method: 'GET' })
      .then((r) => setList(r.changes))
      .catch((e) => setError((e as Error).message))
  }, [])
  // a container without a unit is logged by its ID
  const names = new Map(snapshot?.containers.map((c) => [c.id.slice(0, 12), c.name]))
  const rows = (list ?? []).map((e) => ({ ...e, label: actionLabel(e.action), target: (e.target && names.get(e.target)) ?? e.target }))
  const words = query.toLowerCase().split(/\s+/)
  const shown = rows.filter((e) => {
    const text = `${e.label} ${e.target ?? ''} ${e.user} ${e.error ?? ''}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
  return (
    <div className="flex max-w-[1000px] flex-col gap-3">
      <p className="m-0 text-[13px] text-muted">{m.changes_intro()}</p>
      <input
        type="search"
        className="field w-full sm:w-[280px]"
        placeholder={m.changes_search()}
        aria-label={m.changes_search()}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setLimit(PAGE)
        }}
      />
      {error && (
        <p role="alert" className="m-0 text-[13px] text-bad-fg">
          {error}
        </p>
      )}
      {list && (
        <section className="panel" aria-label={m.settings_tab_changes()}>
          {!shown.length && <p className="m-0 px-4 py-6 text-center text-[13px] text-muted">{list.length ? m.changes_none() : m.changes_empty()}</p>}
          <ul className="m-0 list-none p-0">
            {shown.slice(0, limit).map((e, i) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: two changes can share a millisecond, and the list is only appended to
                key={`${e.at}-${i}`}
                data-testid="change-row"
                className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-b border-line px-4 py-2.5 text-[13px] last:border-0"
              >
                <span className="w-[130px] flex-none text-faint tabular-nums">{dateTime(e.at)}</span>
                <span className="w-[90px] flex-none truncate font-mono text-[12px] text-subtle" title={e.user}>
                  {e.user}
                </span>
                <span className="min-w-[200px] grow basis-0">
                  <span className="font-medium">{e.label}</span>
                  {e.target && <span className="ml-2 font-mono text-[12px] text-muted [overflow-wrap:anywhere]">{e.target}</span>}
                  {e.error && (
                    <span className="block text-bad-fg [overflow-wrap:anywhere]">
                      {m.changes_failed()}: {e.error}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {shown.length > limit && (
        <button type="button" className="btn self-center" onClick={() => setLimit((n) => n + PAGE)}>
          {m.system_packages_showMore({ n: Math.min(PAGE, shown.length - limit) })}
        </button>
      )}
    </div>
  )
}
