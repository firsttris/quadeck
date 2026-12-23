import { createFileRoute, Link } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApps, useEditKey } from '~/components/Apps'
import { useBusy } from '~/components/Busy'
import { ContextMenu, type ContextTarget } from '~/components/ContextMenu'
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
import { DeskBar, DeskDialog, deskAt, deskName } from '~/components/DeskBar'
import { type DefaultItem, EditableGrid, type GridHandle, type GridSpec, recentlyDragged } from '~/components/EditableGrid'
import { EditBar, iconSizeLabel } from '~/components/EditBar'
import { Glyph } from '~/components/Glyph'
import type { MenuItem } from '~/components/Menu'
import { MetricCard, type MetricCardId, MetricDialog } from '~/components/MetricCards'
import { ConfirmDialog } from '~/components/Modal'
import { OwnApp } from '~/components/OwnApp'
import { PictureSearch } from '~/components/PictureSearch'
import { Dot } from '~/components/Status'
import { useToast } from '~/components/Toast'
import { useWallpaperUpload, wallpaperLabel } from '~/components/WallpaperSelect'
import { type CatalogEntry, type CatalogKind, type Configurable, NoteDialog, NoteWidget, WIDGET_DRAG, WidgetCatalog, WidgetSettingsDialog, widgetName } from '~/components/Widgets'
import { api } from '~/lib/api'
import { ownAppId, PHONE_HOME } from '~/lib/apps'
import { blockKind, groupDefaults, ICON_ROWS, ownAppDefaults, PAGE_GRID, type PageBreakpoint, savedPage, WIDE } from '~/lib/desktop-grid'
import { setEditMode, toggleEditMode, useEditMode } from '~/lib/edit-mode'
import { calendarLabel, diskSize, pct, relative } from '~/lib/format'
import { useMetricHistory } from '~/lib/history'
import { useLive } from '~/lib/live'
import { getDashboardLayout } from '~/lib/server-fns'
import { setWallpaper, useWallpaper, useWallpapers } from '~/lib/wallpaper'
import { m } from '~/paraglide/messages'
import { type Desk, deskCookie, deskOf, MAIN_DESK } from '~/shared/desks'
import { groupId, isAlone, isGroupId } from '~/shared/groups'
import { type DashboardLayout, type GridItem, ICON_SIZES, type IconSize, type LayoutScope } from '~/shared/layout'
import type { PluginInfo } from '~/shared/plugins'
import type { Disk, Share, Snapshot, Unit } from '~/shared/types'
import { healthcheckContainerId } from '~/shared/units'
import { BUILTIN_CARDS, type BuiltinCard, defaultConfig, INSTANCE_KINDS, type InstanceKind, isBuiltinCard, WIDGETS, type WidgetInstance } from '~/shared/widgets'

export const Route = createFileRoute('/_app/')({
  // ?edit opens the edit mode (command palette: "Edit overview")
  validateSearch: (s: Record<string, unknown>): { edit?: boolean } => (s.edit === true || s.edit === '1' || s.edit === 'true' ? { edit: true } : {}),
  loader: () => getDashboardLayout(),
  gcTime: 0, // it changes on the page itself: coming back must not start from the layout of the last visit
  component: Overview,
})

// ---------- card grid (level 1) ----------

/** The cards with a place of their own; the apps are blocks per group (desktop-grid.ts). */
type CardId = Exclude<BuiltinCard, 'services'>
const CARDS = BUILTIN_CARDS.filter((id): id is CardId => id !== 'services')

// Gauge + one-hour chart; height follows the content.
// Metric cards have a fixed height (the chart fills it) and can be made small and square.
const GAUGE = { h: 5, minW: 2, minH: 4 }

/** Default card layout per breakpoint (h omitted = height follows the content); larger screens: onScreen. */
const CARD_DEFAULTS: Record<string, Record<CardId, Omit<DefaultItem, 'i'>>> = {
  lg: {
    // the apps on the left (desktop-grid.ts), the widgets in a column on the right
    cpu: { x: 8, y: 0, w: 2, ...GAUGE },
    ram: { x: 10, y: 0, w: 2, ...GAUGE },
    temp: { x: 8, y: 5, w: 2, ...GAUGE },
    net: { x: 10, y: 5, w: 2, ...GAUGE },
    gpu: { x: 8, y: 40, w: 4, ...GAUGE },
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
    storage: { x: 0, y: 200, w: 3, minW: 2, minH: 3 },
    timers: { x: 3, y: 200, w: 3, minW: 2, minH: 3 },
    shares: { x: 0, y: 300, w: 3, minW: 2, minH: 3 },
  },
  // small charts in pairs, lists across
  phone: {
    cpu: { x: 0, y: 100, w: 2, ...GAUGE },
    ram: { x: 2, y: 100, w: 2, ...GAUGE },
    temp: { x: 0, y: 108, w: 2, ...GAUGE },
    net: { x: 2, y: 108, w: 2, ...GAUGE },
    gpu: { x: 0, y: 116, w: 2, ...GAUGE },
    power: { x: 2, y: 116, w: 2, ...GAUGE },
    storage: { x: 0, y: 200, w: 4, minW: 2, minH: 3 },
    timers: { x: 0, y: 300, w: 4, minW: 2, minH: 3 },
    shares: { x: 0, y: 400, w: 4, minW: 2, minH: 3 },
  },
}

/** Where an added widget goes first: below everything, a third (desktop) or half (tablet) wide. */
const below = { lg: { x: 0, y: 900, w: 4, minW: 2, minH: 3 }, md: { x: 0, y: 900, w: 3, minW: 2, minH: 3 }, phone: { x: 0, y: 900, w: 4, minW: 2, minH: 3 } }
const INSTANCE_DEFAULTS: Record<InstanceKind, Record<string, Omit<DefaultItem, 'i'>>> = {
  // the starter widgets of a fresh install sit next to the apps, above storage
  updates: { lg: { x: 8, y: 20, w: 4, minW: 2, minH: 3 }, md: { x: 0, y: 190, w: 3, minW: 2, minH: 3 }, phone: { x: 0, y: 50, w: 4, minW: 2, minH: 3 } },
  backups: { lg: { x: 8, y: 30, w: 4, minW: 2, minH: 3 }, md: { x: 3, y: 190, w: 3, minW: 2, minH: 3 }, phone: { x: 0, y: 60, w: 4, minW: 2, minH: 3 } },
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

/** The default for one breakpoint. Screens above lg have the same, with the widget column at their right edge. */
function onScreen<T extends { x: number }>(defaults: Record<string, T>, bp: string): T {
  const own = defaults[bp]
  if (own) return own
  const { lg } = defaults
  return lg!.x < 8 ? lg! : { ...lg!, x: lg!.x + PAGE_GRID.cols[bp as PageBreakpoint] - PAGE_GRID.cols.lg }
}
const cardDefault = (id: CardId, bp: string) => onScreen({ lg: CARD_DEFAULTS.lg![id], ...(CARD_DEFAULTS[bp] && { [bp]: CARD_DEFAULTS[bp][id] }) }, bp)

const isOwnApp = (id: string) => PHONE_HOME.some((app) => ownAppId(app.id) === id)

/** A folder or a single app has the size of an icon, an open group finds its own. */
const folderSize = (icon: boolean) => (icon ? { w: 1, h: ICON_ROWS } : { w: 4, h: 0 })

// ---------- page ----------

function Overview() {
  const { snapshot } = useLive()
  const initial = Route.useLoaderData()
  const [layout, setLayout] = useState<DashboardLayout>(initial)
  const grid = useRef<GridHandle | null>(null)
  const editing = useEditMode()
  const [desk, setDesk] = useState(initial.desk)
  const [switched, setSwitched] = useState(false)
  const openDesk = useCallback((id: string) => {
    // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API needs HTTPS, Quadeck often runs without it at home
    document.cookie = deskCookie(id)
    setDesk(id)
    setSwitched(true)
    window.scrollTo(0, 0)
  }, [])
  useEffect(() => () => setEditMode(false), []) // leaving the page ends it
  const say = useToast()
  const { edit } = Route.useSearch()
  const navigate = Route.useNavigate()
  useEffect(() => {
    if (!edit) return
    setEditMode(true)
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
  const pluginTitles = usePluginTitles(layout.widgets.some((w) => w.kind === 'plugin'))

  const wallpaper = useWallpaper()
  const [pictures, setPictures] = useState(false)
  const wallpapers = useWallpapers()
  const { upload: uploadWallpaper } = useWallpaperUpload()
  const coarse = editing && window.matchMedia('(pointer: coarse)').matches
  useEditKey(toggleEditMode)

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
  const setFolder = (id: string, folder: boolean) => {
    setLayout((l) => ({ ...l, folders: folder ? [...l.folders, id] : l.folders.filter((x) => x !== id) }))
    api('/api/layout/hidden', { body: { id, folder } }).catch((e) => say((e as Error).message, 'bad'))
    // an icon and an open group have different sizes: it gets the other one, at the same spot
    for (const [bp, items] of Object.entries(layout.layouts.page)) {
      const at = items.find((it) => it.i === id)
      if (at) save('page', bp, [{ ...at, ...folderSize(folder) }])
    }
  }

  const resetting = useBusy()
  const reset = () =>
    resetting.run('reset', async () => {
      try {
        await api('/api/layout', { method: 'DELETE' })
        setLayout((l) => ({ ...l, layouts: { page: {}, tiles: {} }, hidden: [], folders: [], iconSize: 'md' }))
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
  const visible = CARDS.filter((id) => !layout.hidden.includes(id) && available(id))
  // "services" hides all apps, a group's id only that group
  const appsOff = layout.hidden.includes('services')
  const groups = appsOff ? [] : snapshot.services.filter((g) => !layout.hidden.includes(groupId(g.name)))
  const hiddenGroups = layout.hidden.filter(isGroupId)
  // what lies on the desktop that is open
  const here = (id: string) => deskOf(layout, id) === desk
  const groupsHere = groups.filter((g) => here(groupId(g.name)))
  const cardsHere = visible.filter(here)
  const widgetsHere = layout.widgets.filter((w) => here(w.id))
  const shownIds = [...groupsHere.map((g) => groupId(g.name)), ...(desk === MAIN_DESK ? PHONE_HOME.map((app) => ownAppId(app.id)) : []), ...cardsHere, ...widgetsHere.map((w) => w.id)]

  // ---- several desktops ----
  const moveToDesk = (ids: string[], to: string) => {
    if (ids.every((id) => deskOf(layout, id) === to)) return
    setLayout((l) => ({ ...l, onDesk: { ...l.onDesk, ...Object.fromEntries(ids.map((id) => [id, to])) } }))
    api('/api/layout/desks', { body: { move: ids, to } }).catch((e) => say((e as Error).message, 'bad'))
  }
  const sendTo = (id: string, to: string) => {
    moveToDesk([id], to)
    say(m.desks_moved({ name: deskName(layout.desks.find((d) => d.id === to)!) }))
  }
  const [deskEdit, setDeskEdit] = useState<Desk | 'new' | null>(null)
  const saveDesk = async (name: string) => {
    if (deskEdit === 'new') {
      const d = await api<Desk>('/api/layout/desks', { body: { name } })
      setLayout((l) => ({ ...l, desks: [...l.desks, d] }))
      openDesk(d.id)
    } else if (deskEdit) {
      await api('/api/layout/desks', { method: 'PUT', body: { id: deskEdit.id, name } })
      setLayout((l) => ({ ...l, desks: l.desks.map((d) => (d.id === deskEdit.id ? { ...d, name } : d)) }))
    }
  }
  const removeDesk = async (d: Desk) => {
    await api(`/api/layout/desks?id=${d.id}`, { method: 'DELETE' })
    setLayout((l) => ({ ...l, desks: l.desks.filter((x) => x.id !== d.id), onDesk: Object.fromEntries(Object.entries(l.onDesk).filter(([, at]) => at !== d.id)) }))
    if (desk === d.id) openDesk(MAIN_DESK)
  }
  const deskMenu = (id: string): MenuItem[] =>
    layout.desks.filter((d) => d.id !== desk).map((d, n) => ({ label: deskName(d), onSelect: () => sendTo(id, d.id), ...(n === 0 && { separator: true, caption: m.desks_moveTo() }) }))
  const [deskTarget, setDeskTarget] = useState<string>()
  useDeskSwitch(layout.desks, desk, openDesk, editing)

  // ---- catalog: add built-in cards again or new widgets ----
  const [catalog, setCatalog] = useState(false)
  const [noteEdit, setNoteEdit] = useState<string | null>(null)
  const [configuring, setConfiguring] = useState<string | null>(null)
  const [removing, setRemoving] = useState<WidgetInstance | null>(null)
  const catalogEntries: CatalogEntry[] = [
    { kind: 'services', count: appsOff || hiddenGroups.length ? 0 : 1 },
    ...CARDS.map((id) => ({
      kind: id,
      count: visible.includes(id) ? 1 : 0,
      unavailable: !available(id) ? (id === 'gpu' ? m.widgets_catalog_noGpu() : m.widgets_catalog_noPower()) : undefined,
    })),
    ...INSTANCE_KINDS.map((k) => ({ kind: k, count: layout.widgets.filter((w) => w.kind === k).length })),
  ]
  /** Puts something new where it was dropped; what is there moves down. */
  const place = (id: string, at: { x: number; y: number }, size: { w: number; h?: number }) => {
    const g = grid.current
    if (!g) return
    const w = Math.min(size.w, PAGE_GRID.cols[g.breakpoint as PageBreakpoint])
    const x = Math.min(at.x, PAGE_GRID.cols[g.breakpoint as PageBreakpoint] - w)
    save('page', g.breakpoint, [...g.items().filter((it) => it.i !== id), { i: id, x, y: at.y, w, h: size.h ?? 0 }])
  }
  const addWidget = async (kind: CatalogKind, at?: { x: number; y: number }) => {
    const bp = grid.current?.breakpoint ?? 'lg'
    if (kind === 'services') {
      for (const id of layout.hidden.filter((x) => x === 'services' || isGroupId(x))) setHidden(id, false)
      setCatalog(false)
      return
    }
    if (isBuiltinCard(kind)) {
      moveToDesk([kind], desk)
      if (at) place(kind, at, cardDefault(kind, bp))
      setHidden(kind, false)
      if (!at) setCatalog(false)
      return
    }
    try {
      const w = await api<WidgetInstance>('/api/layout/widgets', { body: { kind, config: defaultConfig(kind) } })
      moveToDesk([w.id], desk)
      if (at) place(w.id, at, onScreen(INSTANCE_DEFAULTS[kind], bp))
      setLayout((l) => ({ ...l, widgets: [...l.widgets, w] }))
      // dragged out of the gallery: it stays open for the next one
      if (!at || WIDGETS[w.kind].configurable) setCatalog(false)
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
  // How wide a group is by default depends on how many apps it has and whether it is a folder.
  const shape = JSON.stringify([groupsHere.map((g) => [g.name, g.items.length]), layout.folders, shownIds])
  // biome-ignore lint/correctness/useExhaustiveDependencies: only rebuilt when what is on the desktop changes, not on every layout save or live update
  const pageSpec: GridSpec = useMemo(
    () => ({
      ...PAGE_GRID,
      defaults: (bp) => [
        ...groupDefaults(groupsHere, layout.folders, bp as PageBreakpoint),
        ...(desk === MAIN_DESK ? ownAppDefaults(groupsHere, layout.folders, bp as PageBreakpoint) : []),
        ...cardsHere.map((id) => ({ i: id, ...cardDefault(id, bp) })),
        ...widgetsHere.map((w) => ({ i: w.id, ...onScreen(INSTANCE_DEFAULTS[w.kind], bp) })),
      ],
    }),
    [shape],
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: see pageSpec
  const pageSaved = useMemo(() => {
    const own = Object.fromEntries(Object.entries(layout.layouts.page).map(([bp, items]) => [bp, items.filter((it) => here(it.i))]))
    return savedPage(own, groupsHere, layout.folders, shownIds)
  }, [layout.layouts.page, shape])

  const apps = useApps({
    groups,
    folders: layout.folders,
    editing,
    saved: layout.layouts.tiles,
    onSave: (bp, items) => save('tiles', bp, items),
    iconSize: layout.iconSize,
    page: grid,
    onPlace: (id, at) => place(id, at, folderSize(true)),
    onNew: (ids, to = desk) => moveToDesk(ids, to),
    onOverDesk: setDeskTarget,
    onFolder: setFolder,
    onHideGroup: (id) => {
      setHidden(id, true)
      say(m.overview_groups_hidden())
    },
    onGrouped: (to, inPlaceOf) => {
      const id = groupId(to)
      if (layout.hidden.includes(id)) setHidden(id, false) // else the apps would vanish in it
      if (snapshot.services.some((g) => g.name === to)) return
      moveToDesk([id], desk)
      const at = grid.current?.items().find((it) => it.i === inPlaceOf)
      if (at) place(id, at, { w: 2 })
    },
    onRenamed: (from, to) => {
      const [a, b] = [groupId(from), groupId(to)]
      if (snapshot.services.some((g) => g.name === to)) return // joins that group, which has its own place
      const id = (x: string) => (x === a ? b : x)
      setLayout((l) => ({
        ...l,
        folders: l.folders.map(id),
        onDesk: Object.fromEntries(Object.entries(l.onDesk).map(([i, at]) => [id(i), at])),
        layouts: { ...l.layouts, page: Object.fromEntries(Object.entries(l.layouts.page).map(([bp, items]) => [bp, items.map((it) => ({ ...it, i: id(it.i) }))])) },
      }))
      // the default order is alphabetical: without a stored place the group would jump to another one
      const g = grid.current
      if (g)
        save(
          'page',
          g.breakpoint,
          g.items().map((it) => ({ ...it, i: id(it.i) })),
        )
    },
  })
  const single = (id: string) => groups.find((g) => groupId(g.name) === id && isAlone(g))?.items[0]?.key

  const nodes: Record<string, React.ReactNode> = {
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
  for (const g of groups) nodes[groupId(g.name)] = apps.block(g)
  for (const app of PHONE_HOME) nodes[ownAppId(app.id)] = <OwnApp app={app} size={layout.iconSize} editing={editing} />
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

  const settings = (id: string) => (instance(id)?.kind === 'note' ? setNoteEdit(id) : setConfiguring(id))
  const configurable = (id: string) => !!instance(id) && WIDGETS[instance(id)!.kind].configurable

  /** Right click and long press: an app, a group, a widget, or the desktop itself. */
  const contextOf = (el: Element): ContextTarget | undefined => {
    const named = layout.desks.find((d) => d.id === el.closest<HTMLElement>('[data-desk]')?.dataset.desk)
    if (named) return { label: deskName(named), items: [{ label: m.overview_menu_rename(), onSelect: () => setDeskEdit(named) }] }
    const service = apps.menuOf(el)
    if (service) {
      const block = el.closest<HTMLElement>('[data-tile-group]')?.dataset.tileGroup
      const g = groups.find((x) => x.name === block)
      // an app inside a group moves with its group
      if (g && (isAlone(g) || !el.closest('[data-app]'))) service.items.push(...deskMenu(groupId(g.name)))
      return service
    }
    const app = PHONE_HOME.find((x) => x.id === el.closest<HTMLElement>('[data-own-app]')?.dataset.ownApp)
    if (app)
      return {
        label: app.label(),
        items: [
          { label: m.overview_menu_open(), onSelect: () => void navigate({ to: app.sections[0].to }) },
          { label: m.overview_edit_edit(), onSelect: () => setEditMode(true) },
        ],
      }
    if (el.closest('a, button, dialog, [role=dialog], .topbar, .dock, .editbar') && !el.closest('.card-handle')) return undefined
    const id = el.closest<HTMLElement>('[data-widget]')?.dataset.widget
    if (id)
      return {
        label: cardLabel(id),
        items: [
          ...(configurable(id) ? [{ label: m.overview_menu_settings(), onSelect: () => settings(id) }] : []),
          ...(editing ? [] : [{ label: m.overview_menu_arrange(), onSelect: () => setEditMode(true) }]),
          ...deskMenu(id),
          { label: m.common_remove(), danger: true, separator: true, onSelect: () => removeCard(id) },
        ],
      }
    return {
      label: m.overview_menu_desktop(),
      items: [
        { label: m.widgets_catalog_open(), onSelect: () => setCatalog(true) },
        { label: m.overview_services_addLink(), onSelect: apps.addLink },
        { label: m.desks_add(), onSelect: () => setDeskEdit('new') },
        ...wallpapers.map((w, n) => ({ label: wallpaperLabel(w), checked: wallpaper === w, onSelect: () => setWallpaper(w), ...(n === 0 && { separator: true, caption: m.wallpaper_label() }) })),
        { label: m.wallpaper_search_open(), onSelect: () => setPictures(true) },
        { label: m.wallpaper_choose(), onSelect: () => void uploadWallpaper() },
        ...ICON_SIZES.map((z, n) => ({
          label: iconSizeLabel(z),
          checked: layout.iconSize === z,
          onSelect: () => setIconSize(z),
          ...(n === 0 && { separator: true, caption: m.overview_services_iconSize() }),
        })),
        ...(apps.canCloseGaps ? [{ label: m.overview_services_closeGaps(), separator: true, onSelect: apps.closeAllGaps }] : []),
        editing ? { label: m.overview_edit_done(), separator: true, onSelect: () => setEditMode(false) } : { label: m.overview_edit_edit(), separator: true, onSelect: () => setEditMode(true) },
      ],
    }
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: takes what is dragged out of the widget gallery; its + button does the same
    <div
      className="desktop"
      onDragOver={(e) => {
        // let go over the gallery itself or the edit bar: nothing is added
        if (e.dataTransfer.types.includes(WIDGET_DRAG) && !(e.target as Element).closest('.gallery, .editbar')) e.preventDefault()
      }}
      onDrop={(e) => {
        const kind = e.dataTransfer.getData(WIDGET_DRAG) as CatalogKind
        if (!catalogEntries.some((x) => x.kind === kind)) return
        e.preventDefault()
        void addWidget(kind, grid.current?.cellAt(e.clientX, e.clientY))
      }}
    >
      {/* No visible title: this is the desktop. The edit button is in the top bar, failed services are
          the badge in the dock. */}
      <h1 className="sr-only">{m.overview_title()}</h1>
      {snapshot.services.length === 0 && !appsOff && (
        <section className="glass mb-4 flex flex-wrap items-center gap-3 rounded-[14px] px-4 py-3" aria-label={m.overview_cards_services()}>
          <p className="m-0 min-w-0 grow basis-[260px] text-[13px] text-fg-2">{m.overview_services_empty()}</p>
          <button type="button" className="btn sm" onClick={apps.addLink}>
            <Glyph name="plus" size={14} strokeWidth={2} />
            {m.overview_services_addLink()}
          </button>
        </section>
      )}
      {desk !== MAIN_DESK && shownIds.length === 0 && (
        <section className="glass m-auto max-w-[460px] rounded-[14px] px-5 py-4 text-center">
          <p className="mt-0 mb-3 text-[14px] text-fg-2">{m.desks_empty()}</p>
          <button type="button" className="btn sm" onClick={() => setCatalog(true)}>
            <Glyph name="plus" size={14} strokeWidth={2} />
            {m.widgets_catalog_open()}
          </button>
        </section>
      )}
      <EditableGrid
        key={desk}
        className={switched ? 'desk' : undefined}
        gridRef={grid}
        spec={pageSpec}
        ssrBreakpoint="lg"
        ssrWide={WIDE}
        items={shownIds.map((id) => ({ i: id, node: nodes[id] }))}
        saved={pageSaved}
        editing={editing}
        onSave={(bp, items) => save('page', bp, items)}
        handle=".card-handle"
        heightAt={apps.heightAt}
        // an app on its own can be dropped onto a group, which must not move out of its way
        overlaps={(id) => !!single(id)}
        onItemDrag={(id, e) => {
          setDeskTarget(deskAt(e))
          const key = single(id)
          if (key) apps.dragOver(key, e)
        }}
        onItemDrop={(id, e) => {
          setDeskTarget(undefined)
          const to = deskAt(e)
          if (to) {
            if (to === desk) return false // it is there already
            sendTo(id, to)
            return true
          }
          const key = single(id)
          return !!key && apps.drop(key, e)
        }}
        // apps lie on the wallpaper, a group on a light pane, the widgets are cards
        itemClassName={(id) => {
          if (isOwnApp(id)) return 'block'
          if (!isGroupId(id)) return 'card glass'
          const g = groups.find((x) => groupId(x.name) === id)
          return g && blockKind(g, layout.folders) === 'group' ? 'block pane' : 'block'
        }}
        itemData={(id) => (isGroupId(id) || isOwnApp(id) ? undefined : { 'data-widget': id })}
        renderChrome={(id) => {
          if (isGroupId(id) || isOwnApp(id)) return null // the apps and the group's name are their own handles
          const label = cardLabel(id)
          return (
            <>
              {/* the whole widget is the handle; what is inside it rests while customizing. On touch
                  screens it has a grip instead: a finger on the widget scrolls the page. */}
              {coarse ? (
                <div className="card-cover" aria-hidden="true" />
              ) : (
                <button
                  type="button"
                  className="card-handle card-cover"
                  aria-label={m.overview_edit_move({ label })}
                  title={configurable(id) ? m.overview_edit_settingsTitle() : m.overview_edit_dragToMove()}
                  onClick={() => {
                    if (configurable(id) && !recentlyDragged()) settings(id)
                  }}
                />
              )}
              <div className="card-chrome">
                {coarse && (
                  <button type="button" className="editx card-handle" aria-label={m.overview_edit_move({ label })}>
                    <Glyph name="grip" size={14} strokeWidth={2.4} />
                  </button>
                )}
                {configurable(id) && (
                  <button type="button" className="editx no-drag" onClick={() => settings(id)} aria-label={m.overview_edit_settings({ label })} title={m.overview_edit_settingsTitle()}>
                    <Glyph name="settings" size={12} />
                  </button>
                )}
                <button type="button" className="editx no-drag" onClick={() => removeCard(id)} aria-label={m.overview_edit_remove({ label })} title={m.overview_edit_removeTitle()}>
                  <Glyph name="close" size={12} strokeWidth={2.4} />
                </button>
              </div>
            </>
          )
        }}
      />
      <DeskBar desks={layout.desks} current={desk} editing={editing} dropTarget={deskTarget} onOpen={openDesk} onAdd={() => setDeskEdit('new')} onRename={setDeskEdit} />
      <DeskDialog desk={deskEdit} onClose={() => setDeskEdit(null)} onSubmit={saveDesk} onRemove={removeDesk} />
      {editing && (
        <EditBar
          onWidget={() => setCatalog(true)}
          onLink={apps.addLink}
          iconSize={layout.iconSize}
          onIconSize={setIconSize}
          onCloseGaps={apps.canCloseGaps ? apps.closeAllGaps : undefined}
          onReset={() => void reset()}
          resetting={!!resetting.busy}
          hidden={snapshot.hiddenServices}
        />
      )}
      <ContextMenu resolve={contextOf} />
      {apps.dialogs}
      <PictureSearch open={pictures} onClose={() => setPictures(false)} />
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
    </div>
  )
}

/** Left and right to the next desktop: the arrow keys, and on touch screens a swipe across the page. */
function useDeskSwitch(desks: Desk[], current: string, open: (id: string) => void, editing: boolean) {
  const latest = useRef<(by: number) => void>(() => {})
  latest.current = (by) => {
    const next = desks[desks.findIndex((d) => d.id === current) + by]
    if (next) open(next.id)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable], dialog, [role=menu], [role=radiogroup], [role=dialog]') || document.querySelector('dialog[open], [role=menu]')) return
      latest.current(e.key === 'ArrowLeft' ? -1 : 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    if (editing) return // then a finger moves things
    let from: { x: number; y: number; t: number } | undefined
    const onStart = (e: TouchEvent) => {
      const p = e.touches[0]!
      const zoomed = (window.visualViewport?.scale ?? 1) > 1.01 // then a finger moves the picture
      from = zoomed || e.touches.length > 1 || (e.target as Element).closest('dialog, [role=dialog], [role=menu], .deskbar, .topbar') ? undefined : { x: p.clientX, y: p.clientY, t: Date.now() }
    }
    const onEnd = (e: TouchEvent) => {
      const a = from
      from = undefined
      if (!a || Date.now() - a.t > 600) return
      const p = e.changedTouches[0]!
      const [dx, dy] = [p.clientX - a.x, p.clientY - a.y]
      if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) latest.current(dx < 0 ? 1 : -1)
    }
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchend', onEnd, { passive: true })
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchend', onEnd)
    }
  }, [editing])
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
