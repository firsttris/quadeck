// The app tile grid inside a group: how many columns at which width, and how tiles
// are packed without holes. Pure functions, shared by the grid and its tests.

import { verticalCompactor } from 'react-grid-layout/core'
import type { GridItem, IconSize } from '~/shared/layout'

/**
 * Columns per breakpoint. The names are the keys of the saved layouts: the older ones keep their
 * meaning (xs 3, sm 6, md 8, lg 10), the others are spelled out (the server takes up to eight
 * lowercase letters only).
 */
export const TILE_COLS: Record<string, number> = {
  one: 1,
  two: 2,
  xs: 3,
  four: 4,
  five: 5,
  sm: 6,
  seven: 7,
  md: 8,
  nine: 9,
  lg: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  svnteen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  twentya: 21,
  twentyb: 22,
  twentyc: 23,
  twentyd: 24,
  twentye: 25,
  twentyf: 26,
  twentyg: 27,
  twentyh: 28,
}

/** Between two apps of a group. */
export const TILE_GAP = 8
/** Between the apps of a group, sideways and down. */
export const TILE_MARGIN: [number, number] = [TILE_GAP, 8]
/** An app with its name, at every icon size. With the gap it is three rows of the desktop (PAGE_GRID). */
export const TILE_ROW = 100

/**
 * How tall a group with that many rows of apps is, in px (styles.css, .tile-group). What is around
 * the apps and the gap to the next group are together one more row of apps (less 2 px, so that
 * rounding never costs a row). So two groups with one row, one below the other, end where one with
 * three rows ends, and their apps are level with its apps. Phones have no room for that.
 */
export const groupHeight = (rows: number, phone: boolean) => rows * (TILE_ROW + TILE_MARGIN[1]) - TILE_MARGIN[1] + (phone ? 42 : 98)

/** Between the edge of a group and its apps, left and right. */
export const GROUP_PADDING = 10
/** Between the groups on the desktop (PAGE_GRID). */
const PAGE_GAP = 16

/** The icon itself (ServiceTile): narrower than that a column cannot be. */
const ICON: Record<IconSize, number> = { sm: 48, md: 64, lg: 80 }

/**
 * The breakpoint of a group: it has as many columns as it covers on the desktop, so its apps are as
 * far apart as everywhere else, however wide it is. `width`: inside its padding; `column`: from one
 * column of the desktop to the next. Large icons on a phone need more room than that.
 */
export function tileBreakpoint(width: number, column: number, size: IconSize): string {
  const covered = Math.round((width + 2 * GROUP_PADDING + PAGE_GAP) / (column || 120))
  const fit = Math.floor((width + TILE_GAP) / (ICON[size] + TILE_GAP))
  const cols = Math.max(1, Math.min(28, covered, fit))
  return Object.entries(TILE_COLS).find(([, n]) => n === cols)![0]
}

type Sized = { i: string; w: number; h: number }

/** First fit, in the given order: each tile goes to the topmost, then leftmost free spot it fits in. */
export function packTiles(items: Sized[], cols: number): GridItem[] {
  const taken: boolean[][] = []
  const free = (x: number, y: number, w: number, h: number) => {
    for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) if (taken[r]?.[c]) return false
    return true
  }
  return items.map((it) => {
    const w = Math.min(Math.max(1, it.w), cols)
    const h = Math.max(1, it.h)
    let y = 0
    let x = 0
    for (; ; y++) {
      x = Array.from({ length: cols - w + 1 }, (_, c) => c).find((c) => free(c, y, w, h)) ?? -1
      if (x >= 0) break
    }
    for (let r = y; r < y + h; r++) {
      taken[r] ??= []
      for (let c = x; c < x + w; c++) taken[r]![c] = true
    }
    return { i: it.i, x, y, w, h }
  })
}

const readingOrder = (a: GridItem, b: GridItem) => a.y - b.y || a.x - b.x

/**
 * Where the grid shows the tiles: it pulls every tile up as far as it goes (vertical compaction),
 * so tiles below one that left the group are higher on screen than their saved position.
 */
export function shownLayout(items: GridItem[], cols: number): GridItem[] {
  return verticalCompactor
    .compact(
      items.map(({ i, x, y, w, h }) => ({ i, x, y, w, h })),
      cols,
    )
    .map(({ i, x, y, w, h }) => ({ i, x, y, w, h }))
}

/** The same tiles in their reading order (top to bottom, left to right), packed without holes. */
export function closeGaps(items: GridItem[], cols: number): GridItem[] {
  return packTiles([...items].sort(readingOrder), cols)
}

/**
 * Order and sizes for a breakpoint that has no saved layout yet: those of the widest grid the user
 * has arranged, so a new, wider grid starts with their order instead of the detected one. Tiles
 * that grid does not know follow in the given order.
 */
export function seedOrder(keys: string[], saved: Record<string, GridItem[]>): Sized[] {
  const known = new Set(keys)
  const ref = Object.entries(TILE_COLS)
    .sort((a, b) => b[1] - a[1])
    .map(([bp, cols]) => ({ cols, items: (saved[bp] ?? []).filter((it) => known.has(it.i)) }))
    .find((r) => r.items.length > 0)
  const placed = ref
    ? shownLayout(ref.items, ref.cols)
        .sort(readingOrder)
        .map(({ i, w, h }) => ({ i, w, h }))
    : []
  const seen = new Set(placed.map((it) => it.i))
  return [...placed, ...keys.filter((k) => !seen.has(k)).map((i) => ({ i, w: 1, h: 1 }))]
}
