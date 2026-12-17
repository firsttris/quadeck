import { createFileRoute, Link } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { actionBusyLabel, useActions } from '~/components/Actions'
import { BusyButton, useBusy } from '~/components/Busy'
import {
  AlertsWidget,
  BackupsWidget,
  ContainersWidget,
  DevicesWidget,
  DiskWidget,
  LinksWidget,
  LoginsWidget,
  PluginWidgetView,
  ServiceWidget,
  SpeedWidget,
  UpdatesWidget,
} from '~/components/DashWidgets'
import { type DefaultItem, EditableGrid, type GridSpec } from '~/components/EditableGrid'
import { Glyph } from '~/components/Glyph'
import { MetricCard, type MetricCardId, MetricDialog } from '~/components/MetricCards'
import { ConfirmDialog } from '~/components/Modal'
import { HiddenServices, Services, useEditKey } from '~/components/Services'
import { Dot, Pill } from '~/components/Status'
import { useToast } from '~/components/Toast'
import { type CatalogEntry, type CatalogKind, type Configurable, NoteDialog, NoteWidget, WidgetCatalog, WidgetSettingsDialog, widgetName } from '~/components/Widgets'
import { api } from '~/lib/api'
import { calendarLabel, diskSize, pct, relative } from '~/lib/format'
import { useMetricHistory } from '~/lib/history'
import { useLive } from '~/lib/live'
import { getDashboardLayout } from '~/lib/server-fns'
import { m } from '~/paraglide/messages'
import type { DashboardLayout, GridItem, IconSize, LayoutScope } from '~/shared/layout'
import type { PluginInfo } from '~/shared/plugins'
import type { Disk, Share, Snapshot, Unit } from '~/shared/types'
import { failureReason, healthcheckContainerId, unitLabel } from '~/shared/units'
import { BUILTIN_CARDS, type BuiltinCard, defaultConfig, INSTANCE_KINDS, type InstanceKind, isBuiltinCard, WIDGETS, type WidgetInstance } from '~/shared/widgets'

export const Route = createFileRoute('/_app/')({
  // ?edit opens the edit mode (command palette: "Edit overview")
  validateSearch: (s: Record<string, unknown>): { edit?: boolean } => (s.edit === true || s.edit === '1' || s.edit === 'true' ? { edit: true } : {}),
  loader: () => getDashboardLayout(),
  component: Overview,
})

// ---------- card grid (level 1) ----------

type CardId = BuiltinCard

// Gauge + one-hour chart; height follows the content.
// Metric cards have a fixed height (the chart fills it) and can be made small and square.
const GAUGE = { h: 5, minW: 2, minH: 4 }

/** Default card layout per breakpoint (h omitted = height follows the content). */
const CARD_DEFAULTS: Record<string, Record<CardId, Omit<DefaultItem, 'i'>>> = {
  lg: {
    cpu: { x: 0, y: 0, w: 3, ...GAUGE },
    ram: { x: 3, y: 0, w: 3, ...GAUGE },
    temp: { x: 6, y: 0, w: 3, ...GAUGE },
    net: { x: 9, y: 0, w: 3, ...GAUGE },
    services: { x: 0, y: 8, w: 8, minW: 3, minH: 3, autoHeight: true },
    gpu: { x: 8, y: 8, w: 4, ...GAUGE },
    power: { x: 8, y: 50, w: 4, ...GAUGE },
    storage: { x: 8, y: 100, w: 4, minW: 2, minH: 3 },
    timers: { x: 8, y: 200, w: 4, minW: 2, minH: 3 },
    shares: { x: 8, y: 300, w: 4, minW: 2, minH: 3 },
  },
  md: {
    cpu: { x: 0, y: 0, w: 2, ...GAUGE, minW: 1 },
    ram: { x: 2, y: 0, w: 2, ...GAUGE, minW: 1 },
    temp: { x: 4, y: 0, w: 2, ...GAUGE, minW: 1 },
    net: { x: 0, y: 6, w: 3, ...GAUGE, minW: 1 },
    gpu: { x: 3, y: 6, w: 3, ...GAUGE, minW: 1 },
    power: { x: 3, y: 150, w: 3, ...GAUGE, minW: 1 },
    services: { x: 0, y: 12, w: 6, minW: 2, minH: 3, autoHeight: true },
    storage: { x: 0, y: 200, w: 3, minW: 2, minH: 3 },
    timers: { x: 3, y: 200, w: 3, minW: 2, minH: 3 },
    shares: { x: 0, y: 300, w: 3, minW: 2, minH: 3 },
  },
  xs: {
    services: { x: 0, y: 0, w: 1, minH: 3, autoHeight: true },
    cpu: { x: 0, y: 100, w: 1, ...GAUGE, minW: 1 },
    ram: { x: 0, y: 104, w: 1, ...GAUGE, minW: 1 },
    temp: { x: 0, y: 108, w: 1, ...GAUGE, minW: 1 },
    net: { x: 0, y: 112, w: 1, ...GAUGE, minW: 1 },
    gpu: { x: 0, y: 116, w: 1, ...GAUGE, minW: 1 },
    power: { x: 0, y: 120, w: 1, ...GAUGE, minW: 1 },
    storage: { x: 0, y: 200, w: 1, minH: 3 },
    timers: { x: 0, y: 300, w: 1, minH: 3 },
    shares: { x: 0, y: 400, w: 1, minH: 3 },
  },
}

/** Where an added widget goes first: below everything, a third (desktop) or half (tablet) wide. */
const below = { lg: { x: 0, y: 900, w: 4, minW: 2, minH: 3 }, md: { x: 0, y: 900, w: 3, minW: 2, minH: 3 }, xs: { x: 0, y: 900, w: 1, minH: 3 } }
const INSTANCE_DEFAULTS: Record<InstanceKind, Record<string, Omit<DefaultItem, 'i'>>> = {
  // the starter widgets of a fresh install sit next to the services, above storage
  updates: { lg: { x: 8, y: 20, w: 4, minW: 2, minH: 3 }, md: { x: 0, y: 190, w: 3, minW: 2, minH: 3 }, xs: { x: 0, y: 50, w: 1, minH: 3 } },
  backups: { lg: { x: 8, y: 30, w: 4, minW: 2, minH: 3 }, md: { x: 3, y: 190, w: 3, minW: 2, minH: 3 }, xs: { x: 0, y: 60, w: 1, minH: 3 } },
  disk: below,
  containers: below,
  alerts: below,
  service: below,
  devices: below,
  speed: below,
  logins: below,
  links: below,
  note: below,
  plugin: below,
}

const PAGE_GRID_BASE = { breakpoints: { lg: 960, md: 640, xs: 0 }, cols: { lg: 12, md: 6, xs: 1 }, rowHeight: 20, margin: [16, 16] as [number, number] }

// ---------- page ----------

function Overview() {
  const { snapshot } = useLive()
  const initial = Route.useLoaderData()
  const [layout, setLayout] = useState<DashboardLayout>(initial)
  const [editing, setEditing] = useState(false)
  const say = useToast()
  const { edit } = Route.useSearch()
  const navigate = Route.useNavigate()
  useEffect(() => {
    if (!edit) return
    setEditing(true)
    void navigate({ search: {}, replace: true })
  }, [edit, navigate])
  const instance = (id: string) => layout.widgets.find((w) => w.id === id)
  const cardLabel = (id: string) => {
    const w = instance(id)
    if (w?.kind === 'note' && w.config.title) return w.config.title
    if (w?.kind === 'disk' && w.config.mount) return m.widgets_disk_title({ mount: w.config.mount })
    if (w?.kind === 'containers') return w.config.metric === 'cpu' ? m.widgets_containers_titleCpu() : m.widgets_containers_titleRam()
    if (w?.kind === 'service' && w.config.unit) return w.config.unit.replace(/\.service$/, '')
    if (w?.kind === 'links' && w.config.title) return w.config.title
    if (w?.kind === 'plugin') return pluginTitles[`${w.config.plugin}/${w.config.widget}`] ?? widgetName('plugin')
    if (w) return widgetName(w.kind)
    return isBuiltinCard(id) ? widgetName(id) : id
  }
  const failed = snapshot.units.filter((u) => u.active === 'failed')
  const pluginTitles = usePluginTitles(layout.widgets.some((w) => w.kind === 'plugin'))

  useEditKey(() => setEditing((v) => !v))

  const save = useCallback(
    (scope: LayoutScope, bp: string, items: GridItem[]) => {
      setLayout((l) => {
        const byId = new Map((l.layouts[scope][bp] ?? []).map((it) => [it.i, it]))
        for (const it of items) byId.set(it.i, it)
        return { ...l, layouts: { ...l.layouts, [scope]: { ...l.layouts[scope], [bp]: [...byId.values()] } } }
      })
      api('/api/layout', { body: { scope, breakpoint: bp, items } }).catch((e) => say(m.overview_edit_layoutNotSaved({ msg: (e as Error).message }), 'bad'))
    },
    [say],
  )

  const setIconSize = (iconSize: IconSize) => {
    setLayout((l) => ({ ...l, iconSize }))
    api('/api/layout', { body: { iconSize } }).catch((e) => say(m.overview_edit_layoutNotSaved({ msg: (e as Error).message }), 'bad'))
  }

  const setHidden = (id: string, hidden: boolean) => {
    setLayout((l) => ({ ...l, hidden: hidden ? [...l.hidden, id] : l.hidden.filter((x) => x !== id) }))
    api('/api/layout/hidden', { body: { id, hidden } }).catch((e) => say((e as Error).message, 'bad'))
  }

  const resetting = useBusy()
  const reset = () =>
    resetting.run('reset', async () => {
      try {
        await api('/api/layout', { method: 'DELETE' })
        setLayout((l) => ({ layouts: { page: {}, tiles: {} }, hidden: [], widgets: l.widgets, iconSize: 'md' }))
        say(m.overview_edit_layoutReset())
      } catch (e) {
        say((e as Error).message, 'bad')
      }
    })

  // The GPU card only exists when there is a GPU.
  const hasGpu = !!snapshot.system?.gpus?.length
  // The power card once the server reported power.
  const hasPower = !!snapshot.power
  const available = (id: CardId) => (id !== 'gpu' || hasGpu) && (id !== 'power' || hasPower)
  const visible = BUILTIN_CARDS.filter((id) => !layout.hidden.includes(id) && available(id))
  const shownIds = [...visible, ...layout.widgets.map((w) => w.id)]

  // ---- catalog: add built-in cards again or new widgets ----
  const [catalog, setCatalog] = useState(false)
  const [noteEdit, setNoteEdit] = useState<string | null>(null)
  const [configuring, setConfiguring] = useState<string | null>(null)
  const [removing, setRemoving] = useState<WidgetInstance | null>(null)
  const catalogEntries: CatalogEntry[] = [
    ...BUILTIN_CARDS.map((id) => ({
      kind: id,
      count: visible.includes(id) ? 1 : 0,
      unavailable: !available(id) ? (id === 'gpu' ? m.widgets_catalog_noGpu() : m.widgets_catalog_noPower()) : undefined,
    })),
    ...INSTANCE_KINDS.map((k) => ({ kind: k, count: layout.widgets.filter((w) => w.kind === k).length })),
  ]
  const addWidget = async (kind: CatalogKind) => {
    if (isBuiltinCard(kind)) {
      setHidden(kind, false)
      setCatalog(false)
      return
    }
    try {
      const w = await api<WidgetInstance>('/api/layout/widgets', { body: { kind, config: defaultConfig(kind) } })
      setLayout((l) => ({ ...l, widgets: [...l.widgets, w] }))
      setCatalog(false)
      // a new note opens for writing, a new disk asks which one
      if (w.kind === 'note') setNoteEdit(w.id)
      if (w.kind === 'disk' || w.kind === 'service' || w.kind === 'links' || w.kind === 'plugin') setConfiguring(w.id)
    } catch (e) {
      say((e as Error).message, 'bad')
    }
  }
  const dropWidget = async (w: WidgetInstance) => {
    try {
      await api(`/api/layout/widgets?id=${encodeURIComponent(w.id)}`, { method: 'DELETE' })
      setLayout((l) => ({
        ...l,
        widgets: l.widgets.filter((x) => x.id !== w.id),
        layouts: { ...l.layouts, page: Object.fromEntries(Object.entries(l.layouts.page).map(([bp, items]) => [bp, items.filter((it) => it.i !== w.id)])) },
      }))
    } catch (e) {
      say((e as Error).message, 'bad')
    }
  }
  const removeCard = (id: string) => {
    const w = instance(id)
    if (!w) return setHidden(id, true)
    // a note or link group with content asks first (it is gone afterwards); the others go right away
    if ((w.kind === 'note' && (w.config.text || w.config.title)) || (w.kind === 'links' && w.config.links.length)) setRemoving(w)
    else void dropWidget(w)
  }
  const replaceWidget = (w: WidgetInstance) => setLayout((l) => ({ ...l, widgets: l.widgets.map((x) => (x.id === w.id ? w : x)) }))
  const history = useMetricHistory('1h')
  const [detail, setDetail] = useState<MetricCardId | null>(null)
  const metric = (id: MetricCardId) => <MetricCard id={id} snapshot={snapshot} history={history.series} now={history.now} onOpen={editing ? () => {} : setDetail} />
  // biome-ignore lint/correctness/useExhaustiveDependencies: only rebuilt when the set of cards changes, not on every layout save
  const pageSpec: GridSpec = useMemo(
    () => ({
      ...PAGE_GRID_BASE,
      defaults: (bp) => [...visible.map((id) => ({ i: id, ...CARD_DEFAULTS[bp]![id] })), ...layout.widgets.map((w) => ({ i: w.id, ...INSTANCE_DEFAULTS[w.kind][bp]! }))],
    }),
    [shownIds.join()],
  )

  const nodes: Record<string, React.ReactNode> = {
    services: (
      <Services groups={snapshot.services} editing={editing} saved={layout.layouts.tiles} onSave={(bp, items) => save('tiles', bp, items)} iconSize={layout.iconSize} onIconSize={setIconSize} />
    ),
    storage: <Storage disks={snapshot.disks} smart={snapshot.smart ?? []} />,
    timers: <Timers units={snapshot.units} />,
    shares: <Shares shares={snapshot.shares} error={snapshot.sources.shares?.error} />,
    cpu: metric('cpu'),
    ram: metric('ram'),
    temp: metric('temp'),
    net: metric('net'),
    gpu: metric('gpu'),
    power: metric('power'),
  }
  for (const w of layout.widgets) {
    if (w.kind === 'note') nodes[w.id] = <NoteWidget widget={w} editing={editing} onEdit={() => setNoteEdit(w.id)} />
    else if (w.kind === 'updates') nodes[w.id] = <UpdatesWidget />
    else if (w.kind === 'backups') nodes[w.id] = <BackupsWidget backup={snapshot.backup} />
    else if (w.kind === 'disk') nodes[w.id] = <DiskWidget config={w.config} snapshot={snapshot} />
    else if (w.kind === 'containers') nodes[w.id] = <ContainersWidget config={w.config} containers={snapshot.containers} />
    else if (w.kind === 'alerts') nodes[w.id] = <AlertsWidget />
    else if (w.kind === 'service') nodes[w.id] = <ServiceWidget config={w.config} snapshot={snapshot} />
    else if (w.kind === 'devices') nodes[w.id] = <DevicesWidget fresh={snapshot.devices?.fresh ?? []} />
    else if (w.kind === 'speed') nodes[w.id] = <SpeedWidget />
    else if (w.kind === 'logins') nodes[w.id] = <LoginsWidget />
    else if (w.kind === 'links') nodes[w.id] = <LinksWidget config={w.config} />
    else if (w.kind === 'plugin') nodes[w.id] = <PluginWidgetView config={w.config} title={pluginTitles[`${w.config.plugin}/${w.config.widget}`] ?? widgetName('plugin')} />
  }
  const configured = layout.widgets.find((w) => w.id === configuring && w.kind !== 'note' && WIDGETS[w.kind].configurable) as Configurable | undefined
  const unitChoices = snapshot.units
    .filter((u) => u.name.endsWith('.service'))
    .map((u) => ({ name: u.name, label: u.description && u.description !== u.name ? `${u.name} · ${u.description}` : u.name }))
  const mounts = snapshot.disks.filter((d) => d.mount).map((d) => ({ mount: d.mount, label: `${d.mount} · ${d.dev} · ${diskSize(d.size)}` }))
  const editedNote = layout.widgets.find((w) => w.id === noteEdit && w.kind === 'note') as (WidgetInstance & { kind: 'note' }) | undefined

  return (
    <>
      {/* No visible title: the navigation and the host card already say where this is, the widgets
          get the room. One slim row with the edit button; the host name only on phones, which
          have no sidebar. */}
      <header className="-mt-1.5 -mb-1 flex min-h-[30px] flex-wrap items-center gap-2">
        <h1 className="sr-only">{m.overview_title()}</h1>
        {/* Failed services share this row instead of a box of their own above the cards. */}
        {failed.length > 0 && <Attention units={failed} snapshot={snapshot} />}
        <button type="button" className={`btn sm ml-auto ${editing ? 'primary' : ''}`} onClick={() => setEditing(!editing)} aria-pressed={editing} title={m.overview_edit_toggleTitle()}>
          <Glyph name={editing ? 'check' : 'edit'} size={14} strokeWidth={2} />
          {editing ? m.overview_edit_done() : m.overview_edit_edit()}
        </button>
      </header>
      {editing && (
        <div className="flex flex-wrap items-center gap-3 rounded-[10px] border border-accent/35 bg-accent/8 px-[14px] py-[10px] text-[13px] text-accent-soft" role="status">
          <span className="grow">{m.overview_edit_help()}</span>
          <button type="button" className="btn sm primary" onClick={() => setCatalog(true)}>
            <Glyph name="plus" size={13} strokeWidth={2} />
            {m.widgets_catalog_open()}
          </button>
          <HiddenServices hidden={snapshot.hiddenServices} />
          <BusyButton className="btn sm" busy={!!resetting.busy} busyLabel={m.common_working()} onClick={() => void reset()}>
            {m.overview_edit_resetLayout()}
          </BusyButton>
        </div>
      )}
      <EditableGrid
        spec={pageSpec}
        ssrBreakpoint="lg"
        items={shownIds.map((id) => ({ i: id, node: nodes[id] }))}
        saved={layout.layouts.page}
        editing={editing}
        onSave={(bp, items) => save('page', bp, items)}
        handle=".card-handle"
        itemClassName="card"
        renderChrome={(id) => {
          const label = cardLabel(id)
          return (
            <div className="card-chrome">
              <button type="button" className="card-handle" aria-label={m.overview_edit_move({ label })} title={m.overview_edit_dragToMove()}>
                <Glyph name="grip" size={15} strokeWidth={3.2} />
              </button>
              {instance(id) && WIDGETS[instance(id)!.kind].configurable && (
                <button
                  type="button"
                  className="no-drag"
                  onClick={() => (instance(id)!.kind === 'note' ? setNoteEdit(id) : setConfiguring(id))}
                  aria-label={m.overview_edit_settings({ label })}
                  title={m.overview_edit_settingsTitle()}
                >
                  <Glyph name="settings" size={14} />
                </button>
              )}
              <button type="button" className="no-drag" onClick={() => removeCard(id)} aria-label={m.overview_edit_remove({ label })} title={m.overview_edit_removeTitle()}>
                <Glyph name="close" size={15} />
              </button>
            </div>
          )
        }}
      />
      {editing && (
        <button
          type="button"
          className="mt-4 grid min-h-[64px] w-full place-items-center rounded-[12px] border-[1.5px] border-dashed border-accent/35 text-[13px] text-accent"
          onClick={() => setCatalog(true)}
        >
          <span className="flex items-center gap-1.5">
            <Glyph name="plus" size={14} strokeWidth={2} />
            {m.widgets_catalog_open()}
          </span>
        </button>
      )}
      <MetricDialog id={detail} snapshot={snapshot} onClose={() => setDetail(null)} />
      <WidgetCatalog open={catalog} entries={catalogEntries} onClose={() => setCatalog(false)} onAdd={addWidget} />
      <NoteDialog widget={editedNote ?? null} onClose={() => setNoteEdit(null)} onSaved={replaceWidget} />
      <WidgetSettingsDialog widget={configured ?? null} mounts={mounts} units={unitChoices} onClose={() => setConfiguring(null)} onSaved={replaceWidget} />
      <ConfirmDialog
        open={!!removing}
        title={m.widgets_remove_title({ name: removing ? cardLabel(removing.id) : '' })}
        body={<p className="m-0">{m.widgets_remove_body()}</p>}
        confirm={m.common_remove()}
        danger
        busyLabel={m.common_deleting()}
        onClose={() => setRemoving(null)}
        onConfirm={() => (removing ? dropWidget(removing) : undefined)}
      />
    </>
  )
}

/** "Plugin · widget" names for the plugin widgets on the page (their own title, not the kind). */
function usePluginTitles(any: boolean): Record<string, string> {
  const [titles, setTitles] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!any) return
    fetch('/api/plugins')
      .then((r) => (r.ok ? (r.json() as Promise<{ plugins: PluginInfo[] }>) : { plugins: [] }))
      .then((d) =>
        setTitles(
          Object.fromEntries(d.plugins.flatMap((p) => (p.manifest?.widgets ?? []).map((w) => [`${p.dir}/${w.id}`, w.title === p.manifest!.name ? w.title : `${p.manifest!.name} · ${w.title}`]))),
        ),
      )
      .catch(() => {})
  }, [any])
  return titles
}

// ---------- what needs attention ----------

/** Failed services, one line each, with the reason and what to do: the first thing on the page. */
function Attention({ units, snapshot }: { units: Unit[]; snapshot: Snapshot }) {
  const { run, busy, busyAction, readonly } = useActions()
  // One line per failed unit; past the first, the others wait behind "+N more" so the row stays slim.
  const [all, setAll] = useState(false)
  const shown = all ? units : units.slice(0, 1)
  return (
    <div className="attention" role="group" aria-label={m.overview_alert_list()}>
      {shown.map((unit) => {
        const reason = failureReason(unit)
        const container = snapshot.containers.find((c) => c.unit === unit.name)
        const name = unit.name.replace(/\.service$/, '')
        const label = unit.healthcheck ? unitLabel(unit) : name
        const detail = `${relative(unit.since)} · ${reason ?? m.overview_alert_stateFailed()}${container && container.name !== name ? ` · ${m.overview_alert_container({ name: container.name })}` : ''}`
        return (
          <section key={unit.name} className="attention-row" aria-label={m.overview_alert_label({ name: unitLabel(unit) })}>
            <Pill tone="bad">{m.overview_alert_pill()}</Pill>
            <span className="attention-text" title={`${label} · ${detail}`} suppressHydrationWarning>
              <Link to="/units/$name" params={{ name }} className="font-mono font-medium text-fg hover:text-accent">
                {label}
              </Link>
              <span className="text-subtle" suppressHydrationWarning>
                {' · '}
                {detail}
              </span>
            </span>
            <Link to="/units/$name" params={{ name }} search={{ tab: 'log' }} className="btn sm">
              {m.overview_alert_showJournal()}
            </Link>
            {!readonly && (
              <BusyButton className="btn sm" busy={busy === unit.name} busyLabel={actionBusyLabel(busyAction ?? 'restart')} onClick={() => run('restart', { kind: 'unit', name: unit.name })}>
                {m.common_restart()}
              </BusyButton>
            )}
          </section>
        )
      })}
      {units.length > 1 && (
        <button type="button" className="btn sm self-start" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? m.overview_alert_less() : m.overview_alert_more({ count: units.length - 1 })}
        </button>
      )}
    </div>
  )
}

// ---------- storage ----------

const SMART_TONE = { ok: 'ok', warning: 'warn', critical: 'bad' } as const

function Storage({ disks, smart }: { disks: Disk[]; smart: Snapshot['smart'] }) {
  const smartLabel = { ok: m.overview_storage_smartOk(), warning: m.overview_storage_smartWarning(), critical: m.overview_storage_smartCritical() }
  const smartOf = (dev: string) => smart.find((x) => x.name === dev && x.supported && !x.standby)
  const total = disks.reduce((a, d) => a + d.size, 0)
  const used = disks.reduce((a, d) => a + d.used, 0)
  return (
    <section className="flex flex-col gap-[14px] p-[18px]" aria-label={m.overview_cards_storage()}>
      <div className="flex items-baseline justify-between">
        <h2 className="h2">{m.overview_cards_storage()}</h2>
        <span className="flex items-center gap-2 text-[12px] text-muted">
          {disks.length ? m.overview_storage_usedOf({ used: diskSize(used), total: diskSize(total) }) : ''}
          <Link to="/disks" className="btn sm no-drag">
            SMART
          </Link>
        </span>
      </div>
      {disks.length === 0 && <p className="m-0 text-[13px] text-muted">{m.overview_storage_empty()}</p>}
      {disks.map((d) => {
        const p = d.size ? d.used / d.size : 0
        const c = p >= 0.9 ? 'var(--color-bad)' : p >= 0.8 ? 'var(--color-warn)' : 'var(--color-accent)'
        return (
          <div key={d.path} className="flex flex-col gap-1.5" data-testid="disk">
            <div className="flex items-center gap-2">
              {smartOf(d.dev) ? <Dot tone={SMART_TONE[smartOf(d.dev)!.level]} label={smartLabel[smartOf(d.dev)!.level]} /> : <span className="w-2" />}
              <span className="w-[64px] truncate font-mono text-[13px]">{d.dev}</span>
              <span className="min-w-0 grow truncate text-[12px] text-muted">{[d.mount, diskSize(d.size), d.fstype].filter(Boolean).join(' · ')}</span>
              <span className="text-[12px] text-subtle" title={d.tempFromSmart ? m.overview_storage_tempSmart() : undefined}>
                {d.tempC !== undefined ? `${Math.round(d.tempC)} °C` : ''}
              </span>
              <span className="chip">{d.role}</span>
            </div>
            <div className="bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)} aria-label={m.overview_storage_used({ what: d.mount })}>
              <div className="fill" style={{ width: `${(p * 100).toFixed(1)}%`, background: c }} />
            </div>
            <div className="flex justify-between text-[11px] text-muted tabular-nums">
              <span>{m.overview_storage_used({ what: diskSize(d.used) })}</span>
              <span>{pct(p)}</span>
            </div>
          </div>
        )
      })}
    </section>
  )
}

// ---------- timers ----------

function Timers({ units }: { units: Unit[] }) {
  const timers = units
    // Podman healthcheck timers fire every few seconds and would fill the card; the container's health shows them.
    .filter((u) => u.name.endsWith('.timer') && u.active === 'active' && !healthcheckContainerId(u))
    .sort((a, b) => (a.timer?.next ?? Infinity) - (b.timer?.next ?? Infinity))
    .slice(0, 6)
  const byService = new Map(units.map((u) => [u.name, u]))
  return (
    <section className="pt-[18px] pb-1.5" aria-label={m.overview_cards_timers()}>
      <div className="flex items-baseline justify-between px-[18px] pb-2">
        <h2 className="h2">{m.overview_cards_timers()}</h2>
        <Link to="/units" search={{ filter: 'timer' }} className="btn sm">
          {m.overview_timers_all()}
        </Link>
      </div>
      {timers.length === 0 && <p className="m-0 border-t border-line px-[18px] py-3 text-[13px] text-muted">{m.overview_timers_empty()}</p>}
      {timers.map((tm) => {
        const svc = tm.timer?.unit ? byService.get(tm.timer.unit) : undefined
        return (
          <div key={tm.name} className="flex items-center gap-[10px] border-t border-line px-[18px] py-[9px]">
            <Dot tone={svc?.active === 'failed' ? 'bad' : 'ok'} label={svc?.active === 'failed' ? m.overview_timers_lastRunFailed() : m.overview_timers_ok()} />
            <div className="min-w-0 grow">
              <div className="truncate font-mono text-[13px]">{tm.name}</div>
              <div className="text-[12px] text-muted">{calendarLabel(tm.timer?.calendar)}</div>
            </div>
            <span className="font-mono text-[12px] text-subtle" suppressHydrationWarning>
              {relative(tm.timer?.next)}
            </span>
          </div>
        )
      })}
    </section>
  )
}

// ---------- shares ----------

function Shares({ shares, error }: { shares: Share[]; error?: string }) {
  return (
    <section className="pt-[18px] pb-1.5" aria-label={m.overview_cards_shares()}>
      <div className="flex items-baseline justify-between px-[18px] pb-2">
        <h2 className="h2">{m.overview_cards_shares()}</h2>
        <Link to="/shares" className="btn sm no-drag">
          {m.overview_shares_manage()}
        </Link>
      </div>
      {shares.length === 0 && <p className="m-0 border-t border-line px-[18px] py-3 text-[13px] text-muted">{error ? m.overview_shares_unreadable({ error }) : m.overview_shares_empty()}</p>}
      {shares.map((sh) => (
        <div key={`${sh.type}:${sh.name}:${sh.path}`} className="flex items-center gap-[10px] border-t border-line px-[18px] py-[9px]" data-testid="share">
          <span className={`${sh.type === 'SMB' ? 'chip q' : 'chip'} w-[30px] text-center`}>{sh.type}</span>
          <div className="min-w-0 grow">
            <div className="truncate font-medium">{sh.name}</div>
            <div className="truncate font-mono text-[11px] text-muted">
              {sh.path}
              {sh.note ? ` · ${sh.note}` : ''}
            </div>
          </div>
          <span className="max-w-[45%] truncate text-right text-[12px] text-subtle" title={sh.access}>
            {sh.access}
          </span>
        </div>
      ))}
    </section>
  )
}
