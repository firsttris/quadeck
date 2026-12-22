// The grid of the start page: app groups, folders, single apps and widgets in one. Where groups lie
// by default and how layouts saved by older versions carry over. Pure functions.

import type { DefaultItem } from '~/components/EditableGrid'
import { groupId, isAlone, isGroupId } from '~/shared/groups'
import type { GridItem } from '~/shared/layout'
import type { ServiceGroup } from '~/shared/types'
import { ownAppId, PHONE_HOME } from './apps'
import { packTiles } from './tile-grid'

/** Phones have four columns: single apps and folders side by side, everything else across. */
export const PAGE_GRID = { breakpoints: { lg: 960, md: 640, phone: 0 }, cols: { lg: 12, md: 6, phone: 4 }, rowHeight: 20, margin: [16, 16] as [number, number] }
export type PageBreakpoint = keyof typeof PAGE_GRID.cols

/** Rows of a single app or a folder: the icon and its name. */
export const ICON_ROWS = 4

interface Area {
  x: number
  y: number
  w: number
}
/** Where the apps go by default; the widgets keep to the rest (CARD_DEFAULTS). */
const APPS_AREA: Record<PageBreakpoint, Area> = { lg: { x: 0, y: 0, w: 8 }, md: { x: 0, y: 12, w: 6 }, phone: { x: 0, y: 0, w: 4 } }

/** A group is as wide as its apps need, at most half of the area: small groups lie side by side. */
function groupWidth(apps: number, area: number): number {
  if (area <= 4) return apps > 2 ? 4 : 2
  return Math.min(Math.max(2, apps), apps > 8 ? area : Math.min(4, area))
}

type Kind = 'icon' | 'group'
export const blockKind = (g: ServiceGroup, folders: string[]): Kind => (isAlone(g) || folders.includes(groupId(g.name)) ? 'icon' : 'group')

/** The groups packed into an area, in their order. Their height is measured later, so y only says what comes first. */
export function placeGroups(groups: ServiceGroup[], folders: string[], area: Area): GridItem[] {
  const sized = groups.map((g) => {
    if (blockKind(g, folders) === 'icon') return { i: groupId(g.name), w: 1, h: 1 }
    const w = groupWidth(g.items.length, area.w)
    return { i: groupId(g.name), w, h: 1 + Math.ceil(g.items.length / w) }
  })
  const placed = packTiles(sized, area.w)
  // phones: a small group with nothing beside it takes the whole width, so what follows starts below it
  if (area.w <= 4) for (const it of placed) if (it.w === 2 && it.x === 0 && !placed.some((o) => o.x >= 2 && o.y < it.y + it.h && it.y < o.y + o.h)) it.w = area.w
  return placed.map((it) => ({ ...it, x: it.x + area.x, y: it.y + area.y }))
}

/** Default blocks of the groups on one breakpoint. */
export function groupDefaults(groups: ServiceGroup[], folders: string[], bp: PageBreakpoint): DefaultItem[] {
  const placed = placeGroups(groups, folders, APPS_AREA[bp])
  return groups.map((g, n) => {
    const { i, x, y, w } = placed[n]!
    return blockKind(g, folders) === 'icon' ? { i, x, y, w, h: ICON_ROWS, minW: 1, minH: ICON_ROWS, maxW: 4 } : { i, x, y, w, minW: 2, minH: 3, autoHeight: true }
  })
}

/** Quadeck's own apps that are not in the dock of phones: one row of icons below the groups. */
const ownApps = (y: number) => PHONE_HOME.map((app, x) => ({ i: ownAppId(app.id), x, y, w: 1, h: ICON_ROWS }))
export const ownAppDefaults = (bp: PageBreakpoint): DefaultItem[] => (bp === 'phone' ? ownApps(49).map((it) => ({ ...it, minW: 1, minH: ICON_ROWS, maxW: 4 })) : [])

/** A phone layout saved before these apps were on the start page gets their row below its last group. */
function withOwnApps(items: GridItem[], groups: ServiceGroup[], folders: string[]): GridItem[] {
  if (!items.length || items.some((it) => PHONE_HOME.some((app) => it.i === ownAppId(app.id)))) return items
  // places of groups that are gone or hidden are still stored, but nothing lies there
  const shown = new Set(groups.map((g) => groupId(g.name)))
  const y = Math.max(0, ...items.filter((it) => shown.has(it.i)).map((it) => it.y + 1))
  const open = new Set(groups.filter((g) => blockKind(g, folders) === 'group').map((g) => groupId(g.name)))
  // like in the default layout: a last group with nothing beside it takes the whole width, else the row would slide up there
  const wide = items.find(
    (it) =>
      it.y === y - 1 &&
      open.has(it.i) &&
      nothingBeside(
        it,
        items.filter((o) => !isGroupId(o.i) || shown.has(o.i)),
      ),
  )
  return [...items.map((it) => (it === wide ? { ...it, x: 0, w: PAGE_GRID.cols.phone } : it.y >= y ? { ...it, y: it.y + ICON_ROWS } : it)), ...ownApps(y)]
}

/** Whether the columns a block leaves free are empty next to it: what comes above it there also lies above the block itself. */
function nothingBeside(block: GridItem, items: GridItem[]): boolean {
  const over = (it: GridItem, col: number) => it.x <= col && col < it.x + it.w
  const above = (col: number) => items.filter((it) => it !== block && it.y <= block.y && over(it, col)).sort((a, b) => b.y - a.y)[0]
  const cols = Array.from({ length: PAGE_GRID.cols.phone }, (_, col) => col)
  const own = cols.filter((col) => over(block, col)).map(above)
  return cols.filter((col) => !over(block, col)).every((col) => !above(col) || own.includes(above(col)))
}

/**
 * Saved positions as this version uses them. Before, all apps were one card ("services"): the groups
 * then start inside its area, so the widgets around it stay where they were. Phones had one column
 * ("xs"): the same order, across all four.
 */
export function savedPage(saved: Record<string, GridItem[]>, groups: ServiceGroup[], folders: string[]): Record<string, GridItem[]> {
  const out: Record<string, GridItem[]> = {}
  for (const bp of Object.keys(PAGE_GRID.cols) as PageBreakpoint[]) {
    const own = saved[bp] ?? []
    const items = own.length || bp !== 'phone' ? own : (saved.xs ?? []).map((it) => ({ ...it, x: 0, w: PAGE_GRID.cols.phone }))
    const card = items.find((it) => it.i === 'services')
    const rest = items.filter((it) => it.i !== 'services')
    const page = card && !rest.some((it) => isGroupId(it.i)) ? [...placeGroups(groups, folders, card).map((it) => ({ ...it, h: 0 })), ...rest] : rest
    out[bp] = bp === 'phone' ? withOwnApps(page, groups, folders) : page
  }
  return out
}
