import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'
import { JournalBrowser, type SystemFilters } from '~/components/JournalBrowser'
import { LiveJournal, PRIOS, type Prio } from '~/components/LiveJournal'
import { PageTabs } from '~/components/PageTabs'
import { m } from '~/paraglide/messages'
import { JOURNAL_SCOPES, JOURNAL_SINCE, type JournalScope } from '~/shared/journal'

// boot: an offset is kept as a number in the URL (boot=-1), a boot ID as text
type Search = { unit?: string; prio?: Prio; view?: 'system'; bootRef?: never } & Omit<SystemFilters, 'boot'> & { boot?: string | number }
const str = (v: unknown, max: number) => (typeof v === 'string' && v && v.length <= max ? v : undefined)
const int = (v: unknown, ok: (n: number) => boolean) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v ? Number(v) : Number.NaN
  return Number.isInteger(n) && ok(n) ? n : undefined
}

export const Route = createFileRoute('/_app/journal')({
  // Live: unit, prio. System (view=system): q, since, boot, scope, level, src – all in the URL.
  validateSearch: (s: Record<string, unknown>): Search => ({
    unit: typeof s.unit === 'string' && s.unit ? s.unit : undefined,
    prio: PRIOS.some(([k]) => k === s.prio) ? (s.prio as Prio) : undefined,
    view: s.view === 'system' ? 'system' : undefined,
    q: str(s.q, 200),
    since: int(s.since, (n) => (JOURNAL_SINCE as readonly number[]).includes(n)),
    boot: typeof s.boot === 'number' && Number.isInteger(s.boot) ? s.boot : str(s.boot, 40),
    scope: JOURNAL_SCOPES.includes(s.scope as JournalScope) && s.scope !== 'all' ? (s.scope as JournalScope) : undefined,
    level: int(s.level, (n) => n >= 0 && n <= 7),
    src: typeof s.src === 'string' && /^[ui]:.{1,240}$/.test(s.src) ? s.src : undefined,
  }),
  head: () => ({ meta: [{ title: 'Journal · Quadeck' }] }),
  component: Journal,
})

function Journal() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/journal' })
  const router = useRouter()
  const system = search.view === 'system'
  // merged into the address of this moment: two quick changes both count, also before the first one has rendered
  const setFilters = useCallback(
    (patch: Partial<SystemFilters> | null) => {
      // already on the way elsewhere (the search text comes with a delay): stay out of it
      const { pathname, search: at } = router.latestLocation
      if (pathname !== '/journal' || !('view' in at) || at.view !== 'system') return
      void navigate({
        search: (now) => {
          if (!patch) return { view: 'system' }
          const boot = 'boot' in patch ? patch.boot : now.boot
          return { ...now, ...patch, view: 'system', boot: typeof boot === 'string' && /^-?\d+$/.test(boot) ? Number(boot) : boot }
        },
      })
    },
    [navigate, router],
  )
  return (
    <>
      <h1 className="sr-only">Journal</h1>
      <PageTabs
        label={m.journal_tabs()}
        current={system ? 'system' : 'live'}
        tabs={[
          { key: 'live', label: m.journal_tab_live(), link: { to: '/journal', search: { unit: search.unit, prio: search.prio } } },
          { key: 'system', label: m.journal_tab_system(), link: { to: '/journal', search: { view: 'system' } } },
        ]}
      />
      {system ? (
        <JournalBrowser
          filters={{ q: search.q, since: search.since, boot: search.boot === undefined ? undefined : String(search.boot), scope: search.scope, level: search.level, src: search.src }}
          onChange={setFilters}
        />
      ) : (
        <LiveJournal
          unit={search.unit}
          prio={search.prio}
          onUnit={(unit) => void navigate({ search: (s) => ({ ...s, unit }) })}
          onPrio={(k) => void navigate({ search: (s) => ({ ...s, prio: k === 'all' ? undefined : k }) })}
        />
      )}
    </>
  )
}
