// The app tile grid inside a group: how many columns at which width, and how tiles
// are packed without holes. Pure functions, shared by the grid and its tests.

import { verticalCompactor } from 'react-grid-layout/core'
import type { GridItem, IconSize } from '~/shared/layout'

/**
 * Columns per breakpoint, one step per column up to 12 so a tile never gets much wider than its
 * target. The names are also the keys of the saved layouts: the older ones keep their meaning
 * (xs 3, sm 6, md 8, lg 10), the others are spelled out (the server takes lowercase letters only).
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
  fourteen: 14,
  sixteen: 16,
  eighteen: 18,
}

/** Narrowest tile per icon size: the next breakpoint starts once every column has this width. */
export const TILE_WIDTH: Record<IconSize, number> = { sm: 96, md: 116, lg: 136 }

/** The same for grids of up to four columns (small groups, phones): there the icons move closer together, four fit on a phone. */
export const TILE_WIDTH_SMALL: Record<IconSize, number> = { sm: 66, md: 74, lg: 90 }

/** Two side by side also fit into half of a narrow phone (360px). */
const TILE_WIDTH_PAIR: Record<IconSize, number> = { sm: 54, md: 64, lg: 90 }

const tileWidth = (cols: number) => (cols === 2 ? TILE_WIDTH_PAIR : cols <= 4 ? TILE_WIDTH_SMALL : TILE_WIDTH)

/** Breakpoints (minimum width of the group) for an icon size: smaller icons make a denser grid. */
export function tileBreakpoints(size: IconSize): Record<string, number> {
  return Object.fromEntries(Object.entries(TILE_COLS).map(([bp, cols]) => [bp, cols === 1 ? 0 : cols * tileWidth(cols)[size]]))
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
