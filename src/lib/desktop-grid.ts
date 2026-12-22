// The grid of the start page: app groups, folders, single apps and widgets in one. Where groups lie
// by default and how layouts saved by older versions carry over. Pure functions.

import type { DefaultItem } from '~/components/EditableGrid'
import { groupId, isAlone, isGroupId } from '~/shared/groups'
import type { GridItem } from '~/shared/layout'
import type { ServiceGroup } from '~/shared/types'
import { ownAppId, PHONE_HOME } from './apps'
import { packTiles } from './tile-grid'

/**
 * Phones have four columns: single apps and folders side by side, everything else across. Large
 * screens get more columns, so a column stays about as wide as on a laptop (the widths are also in
 * styles.css, .ssr-grid).
 */
export const PAGE_GRID = {
  breakpoints: { ultra: 3600, xxxl: 3000, xxl: 2200, xl: 1760, lg: 960, md: 640, phone: 0 },
  cols: { ultra: 28, xxxl: 24, xxl: 18, xl: 14, lg: 12, md: 6, phone: 4 },
  rowHeight: 20,
  margin: [16, 16] as [number, number],
}
/** The breakpoints above lg, from narrow to wide. */
export const WIDE = ['xl', 'xxl', 'xxxl', 'ultra'] as const
export type PageBreakpoint = keyof typeof PAGE_GRID.cols

/** Rows of a single app or a folder: the icon and its name. */
export const ICON_ROWS = 4
/** Next to groups an icon is as tall as a group with one row, so both line up (phones have no such rows). */
const iconRows = (bp: PageBreakpoint) => (bp === 'phone' ? ICON_ROWS : ICON_ROWS + 1)

interface Area {
  x: number
  y: number
  w: number
}
/** Where the apps go by default; the widgets keep to the rest (CARD_DEFAULTS). */
const appsArea = (bp: PageBreakpoint): Area => (bp === 'phone' ? { x: 0, y: 0, w: 4 } : bp === 'md' ? { x: 0, y: 12, w: 6 } : { x: 0, y: 0, w: PAGE_GRID.cols[bp] - 4 })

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
  const placed = placeGroups(groups, folders, appsArea(bp))
  return groups.map((g, n) => {
    const { i, x, y, w } = placed[n]!
    return blockKind(g, folders) === 'icon' ? { i, x, y, w, h: iconRows(bp), minH: iconRows(bp), fixedSize: true } : { i, x, y, w, minW: 1, minH: 3, autoHeight: true }
  })
}

const COLS = PAGE_GRID.cols.phone

/**
 * Quadeck's own apps that are not in the dock of phones: icons that follow the last block. Next to
 * folders and single apps they go on in that row, like on a phone's home screen; else they are one
 * row of their own at `next`.
 */
function ownApps(blocks: GridItem[], isIcon: (id: string) => boolean, others: GridItem[], next: number): GridItem[] {
  const row = Math.max(0, ...blocks.map((it) => it.y))
  const last = blocks.filter((it) => it.y === row).sort((a, b) => b.x - a.x)[0]
  const from = last && isIcon(last.i) && nothingBeside(last, [...blocks, ...others], last.x + last.w) ? last.x + last.w : COLS
  return PHONE_HOME.map((app, n) => ({ i: ownAppId(app.id), x: (from + n) % COLS, y: from + n < COLS ? row : next, w: 1, h: ICON_ROWS }))
}
const icons = (groups: ServiceGroup[], folders: string[]) => {
  const ids = new Set(groups.filter((g) => blockKind(g, folders) === 'icon').map((g) => groupId(g.name)))
  return (id: string) => ids.has(id)
}

export function ownAppDefaults(groups: ServiceGroup[], folders: string[], bp: PageBreakpoint): DefaultItem[] {
  if (bp !== 'phone') return []
  const blocks = placeGroups(groups, folders, appsArea('phone'))
  // 49: below the groups, above the widgets
  return ownApps(blocks, icons(groups, folders), [], 49).map((it) => ({ ...it, minH: ICON_ROWS, fixedSize: true }))
}

/** A phone layout saved before these apps were on the start page gets them after its last group. */
function withOwnApps(items: GridItem[], groups: ServiceGroup[], folders: string[]): GridItem[] {
  if (!items.length || items.some((it) => PHONE_HOME.some((app) => it.i === ownAppId(app.id)))) return items
  // places of groups that are gone or hidden are still stored, but nothing lies there
  const shown = new Set(groups.map((g) => groupId(g.name)))
  const blocks = items.filter((it) => shown.has(it.i))
  const others = items.filter((it) => !isGroupId(it.i))
  const isIcon = icons(groups, folders)
  const y = Math.max(0, ...blocks.map((it) => it.y + 1))
  // like in the default layout: a last group with nothing beside it takes the whole width, else they would slide up there
  const wide = blocks.find((it) => it.y === y - 1 && !isIcon(it.i) && nothingBeside(it, [...blocks, ...others]))
  const own = ownApps(blocks, isIcon, others, y)
  return [...items.map((it) => (it === wide ? { ...it, x: 0, w: COLS } : it.y >= y ? { ...it, y: it.y + ICON_ROWS } : it)), ...own]
}

/** Whether the columns a block leaves free (from `start` on) are empty next to it: what comes above it there also lies above the block itself. */
function nothingBeside(block: GridItem, items: GridItem[], start = 0): boolean {
  const over = (it: GridItem, col: number) => it.x <= col && col < it.x + it.w
  const above = (col: number) => items.filter((it) => it !== block && it.y <= block.y && over(it, col)).sort((a, b) => b.y - a.y)[0]
  const cols = Array.from({ length: COLS }, (_, col) => col)
  const own = cols.filter((col) => over(block, col)).map(above)
  return cols.filter((col) => col >= start && !over(block, col)).every((col) => !above(col) || own.includes(above(col)))
}

/**
 * A layout on a screen with more columns. Apps on the left stay there and the widgets beside them go
 * to the right edge; when the two are not side by side, everything stays together in the middle.
 */
export function widen(items: GridItem[], from: number, to: number): GridItem[] {
  const isApp = (it: GridItem) => isGroupId(it.i)
  const apps = Math.max(0, ...items.filter(isApp).map((it) => it.x + it.w))
  const widgets = Math.min(from, ...items.filter((it) => !isApp(it)).map((it) => it.x))
  const move = (it: GridItem) => (apps > widgets ? (to - from) / 2 : isApp(it) ? 0 : to - from)
  return items.map((it) => ({ ...it, x: it.x + move(it) }))
}

/**
 * Saved positions as this version uses them. Large screens nobody has arranged yet start with the
 * next smaller one. Before, all apps were one card ("services"): the groups
 * then start inside its area, so the widgets around it stay where they were. Phones had one column
 * ("xs"): the same order, across all four. `shownIds`: what is on the page (without it: every widget).
 */
export function savedPage(saved: Record<string, GridItem[]>, groups: ServiceGroup[], folders: string[], shownIds?: string[]): Record<string, GridItem[]> {
  const out: Record<string, GridItem[]> = {}
  for (const bp of Object.keys(PAGE_GRID.cols) as PageBreakpoint[]) {
    const own = saved[bp] ?? []
    const items = own.length || bp !== 'phone' ? own : (saved.xs ?? []).map((it) => ({ ...it, x: 0, w: PAGE_GRID.cols.phone }))
    const card = items.find((it) => it.i === 'services')
    const rest = items.filter((it) => it.i !== 'services')
    const page = card && !rest.some((it) => isGroupId(it.i)) ? [...placeGroups(groups, folders, card).map((it) => ({ ...it, h: 0 })), ...rest] : rest
    // Icons had a size once: they are one cell now
    const isIcon = icons(groups, folders)
    const sized = page.map((it) => (isIcon(it.i) || PHONE_HOME.some((app) => it.i === ownAppId(app.id)) ? { ...it, w: 1, h: ICON_ROWS } : it))
    // only the first desktop has these apps
    const ownAppsShown = !shownIds || PHONE_HOME.some((app) => shownIds.includes(ownAppId(app.id)))
    out[bp] = bp === 'phone' && ownAppsShown ? withOwnApps(sized, groups, folders) : sized
  }
  let base: PageBreakpoint = 'lg'
  // places of groups and widgets that are gone or hidden are still stored, but nothing lies there
  const groupIds = new Set(groups.map((g) => groupId(g.name)))
  const isShown = (it: GridItem) => (isGroupId(it.i) ? groupIds.has(it.i) : !shownIds || shownIds.includes(it.i))
  for (const bp of WIDE) {
    const own = out[bp]!
    const smaller = out[base]!.filter(isShown)
    // when no more blocks have a place here than lack one, it was not arranged on this screen: the few came from another desktop
    const missing = smaller.filter((it) => !own.some((o) => o.i === it.i))
    if (own.filter(isShown).length > missing.length) base = bp
    else {
      const moved = widen(smaller, PAGE_GRID.cols[base], PAGE_GRID.cols[bp])
      out[bp] = [...own, ...moved.filter((it) => missing.some((x) => x.i === it.i))]
    }
  }
  return out
}
