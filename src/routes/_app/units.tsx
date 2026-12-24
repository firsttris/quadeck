import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { actionBusyLabel, useActions } from '~/components/Actions'
import { BusyButton } from '~/components/Busy'
import { ContainerUsageView } from '~/components/ContainerUsage'
import { Glyph } from '~/components/Glyph'
import { PageTabs } from '~/components/PageTabs'
import { RemoveQuadletDialog } from '~/components/QuadletEditor'
import { type MenuItem, RowMenu } from '~/components/RowMenu'
import { kindGlyph, kindLabel, rowDetail, rowStatus, StartCell, useServiceMenu } from '~/components/ServiceParts'
import { Sparkline } from '~/components/Sparkline'
import { Pill } from '~/components/Status'
import { TimersView } from '~/components/Timers'
import { age, bytes, num } from '~/lib/format'
import { useLiveState } from '~/lib/live'
import { buildRows, FILTER_KEYS, type Filter, failed, filters, found, matches, nextSort, type Row, rowKind, rowMemory, rowName, rowSlug, type Sort, type SortKey, sortRows } from '~/lib/unit-rows'
import { m } from '~/paraglide/messages'

export const Route = createFileRoute('/_app/units')({
  validateSearch: (s: Record<string, unknown>): { filter?: Filter; view?: 'usage'; container?: string } => ({
    filter: FILTER_KEYS.some((k) => k === s.filter) ? (s.filter as Filter) : undefined,
    view: s.view === 'usage' ? 'usage' : undefined,
    container: typeof s.container === 'string' && /^[\w.-]{1,128}$/.test(s.container) ? s.container : undefined,
  }),
  head: () => ({ meta: [{ title: `${m.units_title()} · Quadeck` }] }),
  component: Services,
})

/** Every service systemd runs on this host: containers from Quadlets, system services and scheduled jobs. */
function Services() {
  const { snapshot } = useLiveState()
  const navigate = useNavigate()
  const rows = buildRows(snapshot.units, snapshot.containers)
  const { filter = 'all', view, container } = Route.useSearch()
  const { run, busy, busyAction, readonly } = useActions()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>()
  const shown = sortRows(
    rows.filter((r) => matches(r, filter) && found(r, query.trim())),
    sort,
    (r) => rowStatus(r).label,
  )
  const heading = (key: SortKey, label: string) => <SortHeading label={label} sort={sort?.key === key ? sort : undefined} onClick={() => setSort((s) => nextSort(s, key))} />
  const ariaSort = (key: SortKey) => (sort?.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined)
  const counts = Object.fromEntries(FILTER_KEYS.map((k) => [k, rows.filter((r) => matches(r, k)).length]))
  counts.timer = snapshot.units.filter((u) => u.kind === 'timer').length // the schedule view lists timers, not services
  const usage = view === 'usage'
  const newItems: MenuItem[] = [
    { label: m.units_new_container(), onSelect: () => void navigate({ to: '/quadlets', search: { new: true } }) },
    { label: m.units_new_compose(), onSelect: () => void navigate({ to: '/quadlets', search: { import: true } }) },
    { label: m.units_new_unit(), onSelect: () => void navigate({ to: '/systemd', search: { new: true } }) },
    { label: m.units_new_timer(), onSelect: () => void navigate({ to: '/units', search: { filter: 'timer' } }) },
  ]
  return (
    <>
      <h1 className="sr-only">{m.units_title()}</h1>
      <PageTabs
        label={m.units_tabs()}
        current={usage ? 'usage' : 'list'}
        tabs={[
          { key: 'list', label: m.units_tab_list(), count: rows.length, link: { to: '/units', search: {} } },
          ...(snapshot.containers.length ? [{ key: 'usage', label: m.usage_tab(), link: { to: '/units' as const, search: { view: 'usage' as const } } }] : []),
        ]}
      >
        <Link to="/quadlets" className="btn sm">
          <Glyph name="file" size={14} />
          <span className="max-sm:sr-only">{m.units_quadletFiles()}</span>
        </Link>
        {!readonly && (
          <RowMenu
            label={m.units_newService()}
            items={newItems}
            className="btn sm primary"
            trigger={
              <>
                <Glyph name="plus" size={14} strokeWidth={2} />
                <span className="max-sm:sr-only">{m.units_newService()}</span>
              </>
            }
          />
        )}
      </PageTabs>
      {snapshot.sources.systemd.error && (
        <p className="m-0 text-[13px] text-warn-fg">
          {m.units_systemdDown()} {snapshot.sources.systemd.error}
        </p>
      )}
      {snapshot.sources.podman.error && (
        <p className="m-0 text-[13px] text-warn-fg">
          {m.units_podmanDown()} {snapshot.sources.podman.error}
        </p>
      )}
      {usage ? (
        <ContainerUsageView open={container} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div role="group" aria-label={m.units_filter()} className="chiprow">
              {filters().map(([k, label]) => (
                <Link key={k} to="/units" search={k === 'all' ? {} : { filter: k }} className="seg" activeOptions={{ exact: true }} aria-current={filter === k ? 'page' : undefined}>
                  {label}
                  <span className="tab-count">{counts[k]}</span>
                </Link>
              ))}
              {counts.failed! > 0 && (
                <Link to="/units" search={filter === 'failed' ? {} : { filter: 'failed' }} className="seg" activeOptions={{ exact: true }} aria-current={filter === 'failed' ? 'page' : undefined}>
                  <span className="dot bad" />
                  {m.units_onlyProblems()}
                  <span className="tab-count">{counts.failed}</span>
                </Link>
              )}
            </div>
            {filter !== 'timer' && (
              <input
                type="search"
                className="field w-full sm:ml-auto sm:w-[240px]"
                placeholder={m.units_search_placeholder()}
                aria-label={m.units_search_label()}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape' || !query) return
                  // the first Esc clears the field, the next one closes the window as everywhere
                  e.stopPropagation()
                  setQuery('')
                }}
              />
            )}
          </div>
          {filter === 'timer' ? (
            <TimersView />
          ) : (
            <div className="panel relative overflow-x-auto bg-panel-2 bg-none" tabIndex={-1}>
              <table className="tbl rows">
                <thead>
                  <tr>
                    <th className="w-full 2xl:w-[36%]" aria-sort={ariaSort('name')}>
                      {/* takes the width the others leave, but never less than this; wide screens share it out */}
                      <div className="min-w-[9rem] sm:min-w-[11rem]">{heading('name', m.units_col_unit())}</div>
                    </th>
                    <th className="hidden lg:table-cell">{m.units_col_type()}</th>
                    <th className="hidden lg:table-cell" title={m.units_autostartHelp()}>
                      {m.units_col_start()}
                    </th>
                    <th aria-sort={ariaSort('status')}>{heading('status', m.units_col_status())}</th>
                    <th className="hidden !text-right xl:table-cell" aria-sort={ariaSort('cpu')}>
                      {heading('cpu', m.units_col_cpu())}
                    </th>
                    <th className="hidden !text-right sm:table-cell md:max-lg:hidden" aria-sort={ariaSort('ram')}>
                      {heading('ram', m.units_col_ram())}
                    </th>
                    <th className="hidden 2xl:table-cell">{m.units_col_since()}</th>
                    <th className="stick w-px max-sm:hidden">
                      <span className="sr-only">{m.units_col_actions()}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.length === 0 && (
                    <tr>
                      <td colSpan={8} className="text-muted">
                        {query.trim() ? m.units_search_none({ query: query.trim() }) : m.units_empty()}
                      </td>
                    </tr>
                  )}
                  {shown.map((r) => (
                    <ServiceRow key={r.key} row={r} run={run} busy={busy} busyAction={busyAction} readonly={readonly} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  )
}

function SortHeading({ label, sort, onClick }: { label: string; sort?: Sort; onClick: () => void }) {
  return (
    <button
      type="button"
      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-inherit uppercase [font:inherit] [letter-spacing:inherit] hover:text-fg"
      onClick={onClick}
    >
      {label}
      <span aria-hidden="true" className={sort ? 'text-accent' : 'opacity-0'}>
        {sort?.desc ? '↓' : '↑'}
      </span>
    </button>
  )
}

function ServiceRow({
  row,
  run,
  busy,
  busyAction,
  readonly,
}: {
  row: Row
  run: ReturnType<typeof useActions>['run']
  busy: string | null
  busyAction: ReturnType<typeof useActions>['busyAction']
  readonly: boolean
}) {
  const [removing, setRemoving] = useState(false)
  const { unit: u, container: c } = row
  const name = u?.name ?? c!.name
  const st = rowStatus(row)
  const kind = rowKind(row)
  const detail = rowDetail(row)
  const target = u ? { kind: 'unit' as const, name: u.name } : { kind: 'container' as const, name: c!.name }
  const active = u ? u.active === 'active' || u.active === 'activating' : c!.state === 'running'
  const memory = rowMemory(row)
  // One button for what is usually wanted; everything else in the menu.
  const primary: 'restart' | 'start' = active || u?.active === 'failed' ? 'restart' : 'start'
  // a network or volume is set up once, a timer is run from its schedule (or "Run now" under Scheduled), a build is rebuilt on its page
  const noPrimary = kind === 'network' || kind === 'volume' || kind === 'timer' || kind === 'build'
  const items = useServiceMenu(row, () => setRemoving(true))
  return (
    <tr data-testid="unit-row">
      <td className="max-w-0">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-raised text-subtle" aria-hidden="true">
            <Glyph name={kindGlyph(kind)} size={16} />
          </span>
          <div className="min-w-0 grow">
            <div className="flex min-w-0 items-center gap-2">
              <Link to="/units/$name" params={{ name: rowSlug(row) }} className="truncate font-mono text-[13px] font-medium text-fg hover:text-accent">
                {rowName(row)}
              </Link>
              {/* the chip gives way first, but keeps its first letters; then the name is cut */}
              {c && u && c.name !== u.name.replace(/\.service$/, '') && (
                <span className="chip min-w-12 shrink-[9999] truncate" title={c.name}>
                  {c.name}
                </span>
              )}
            </div>
            {detail && (
              <div title={detail} className={`truncate text-[12px] ${failed(row) ? 'text-bad-fg' : 'text-muted'}`}>
                {detail}
              </div>
            )}
          </div>
        </div>
      </td>
      <td className="hidden lg:table-cell">
        <span className={u?.quadlet ? 'chip q' : 'chip'} title={u?.quadlet ? `Quadlet: ${u.quadlet.file}` : u ? undefined : m.units_containerNoUnit()}>
          {kindLabel(kind)}
        </span>
      </td>
      <td className="hidden lg:table-cell">
        <div className="max-w-[14rem]">
          <StartCell row={row} readonly={readonly} />
        </div>
      </td>
      <td>
        <Pill tone={st.tone}>{st.label}</Pill>
      </td>
      <td className="hidden xl:table-cell">
        {c && c.state === 'running' ? (
          <div className="flex items-center justify-end gap-2">
            <Sparkline values={c.cpuHistory} />
            <span className="w-12 text-right font-mono text-[12px] tabular-nums">{c.cpu !== undefined ? `${num(c.cpu, c.cpu < 10 ? 1 : 0)} %` : '–'}</span>
          </div>
        ) : (
          <div className="text-right text-muted">–</div>
        )}
      </td>
      <td className="hidden text-right font-mono text-[12px] tabular-nums sm:table-cell md:max-lg:hidden">{bytes(memory)}</td>
      <td className="hidden 2xl:table-cell" suppressHydrationWarning>
        {u ? age(u.since) : '–'}
      </td>
      <td className="stick max-sm:hidden">
        <div className="flex justify-end gap-1.5">
          {!readonly && !noPrimary && (
            <BusyButton
              className="btn sm"
              busy={busy === name}
              busyLabel={actionBusyLabel(busyAction ?? primary)}
              onClick={() => run(primary, target)}
              aria-label={primary === 'restart' ? m.units_restartAria({ name }) : m.units_startAria({ name })}
            >
              {primary === 'restart' ? m.units_restart() : m.units_start()}
            </BusyButton>
          )}
          {items.length > 0 && <RowMenu label={m.common_actionsFor({ name })} items={items} />}
          {u?.quadlet && <RemoveQuadletDialog open={removing} name={u.quadlet.file} onClose={() => setRemoving(false)} onRemoved={() => {}} />}
        </div>
      </td>
    </tr>
  )
}
