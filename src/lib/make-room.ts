// What the other blocks of a grid do while one is dragged: they make room sideways, like the icons
// of a phone's home screen. Only when that is not possible does the grid push them down. Pure functions.

import { type Layout, moveElement, verticalCompactor } from 'react-grid-layout/core'
import type { GridItem } from '~/shared/layout'

const cross = (a: GridItem, b: GridItem) => a.i !== b.i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Side by side: at least half of the lower one is next to the other. */
const sameRow = (a: GridItem, b: GridItem) => Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) >= Math.min(a.h, b.h) / 2

/** `at` is put down; what it hits goes `dir` (-1 left, 1 right) and takes along what is in its way. Undefined: no room on that side. */
function push<T extends GridItem>(others: T[], at: T, dir: number, cols: number): T[] | undefined {
  // the nearest one on that side first, so they keep their order
  const out = others.map((it) => ({ ...it })).sort((a, b) => (a.x - b.x) * dir)
  const queue: T[] = [at]
  for (let by = queue.shift(); by; by = queue.shift())
    for (const it of out)
      if (cross(by, it)) {
        it.x = dir < 0 ? by.x - it.w : by.x + by.w
        if (it.x < 0 || it.x + it.w > cols) return undefined
        queue.push(it)
      }
  return [...out, at]
}

/** Single cells only: from where `at` is put down each one moves on by a cell, from row to row, up to the first hole. */
function insert<T extends GridItem>(others: T[], at: T, dir: number, cols: number): T[] | undefined {
  const out = others.map((it) => ({ ...it }))
  let cell = at.y * cols + at.x
  const inCell = (n: number) => out.filter((it) => cross({ i: '', x: n % cols, y: Math.floor(n / cols), w: 1, h: 1 }, it))
  let hit = inCell(cell)
  while (hit.length) {
    const it = hit[0]!
    cell += dir
    if (it.w > 1 || it.h > 1 || cell < 0) return undefined
    hit = inCell(cell).filter((o) => o !== it)
    it.x = cell % cols
    it.y = Math.floor(cell / cols)
  }
  return [...out, at]
}

function sideways<T extends GridItem>(others: T[], from: T, at: T, cols: number): T[] | undefined {
  if (!others.some((it) => cross(at, it))) return [...others, at]
  // along its own row: a pointer that is a little too high or too low does not count
  if (at.x !== from.x && sameRow(at, from)) at = { ...at, y: from.y }
  const hit = others.filter((it) => cross(at, it))
  if (!hit.length) return [...others, at]
  if (at.x !== from.x && at.y === from.y && hit.every((it) => sameRow(it, from))) {
    // into the place it left; a wide one trades places from half the width of its neighbour on
    const dir = Math.sign(at.x - from.x)
    const trade = (n: number) => {
      const x = at.x + dir * n
      return x >= 0 && x + at.w <= cols ? push(others, { ...at, x }, -dir, cols) : undefined
    }
    const widths = hit.map((it) => it.w)
    const half = Math.floor(Math.min(...widths) / 2)
    for (let n = 0; n <= half; n++) {
      const out = trade(n)
      if (out) return out
    }
    for (let x = at.x; x !== from.x; x -= dir) {
      const out = push(others, { ...at, x }, dir, cols)
      if (out) return out
    }
    // not far enough yet: it stays where it was; never enough room: the others go down
    for (let n = half + 1; n <= Math.max(...widths); n++) if (trade(n)) return [...others, from]
    return undefined
  }
  // from another row: apps only, a widget that is dragged down over others should not scatter them
  if ((at.w > 1 && at.h > 1) || hit.some((it) => it.h !== at.h)) return undefined
  const back = at.y * cols + at.x > from.y * cols + from.x ? -1 : 1
  return push(others, at, 1, cols) ?? push(others, at, -1, cols) ?? (at.w === 1 && at.h === 1 ? insert(others, at, back, cols) : undefined)
}

/** The layout with block `id` at `to`, starting from how everything lay before it was picked up. */
export function makeRoom<T extends GridItem>(start: readonly T[], id: string, to: { x: number; y: number }, cols: number): T[] {
  const from = start.find((it) => it.i === id)
  if (!from) return [...start]
  const others = start.filter((it) => it.i !== id)
  const out = sideways(others, from, { ...from, ...to }, cols)
  if (out) return [...verticalCompactor.compact(out, cols)] as T[]
  const copy = start.map((it) => ({ ...it }))
  const moved = moveElement(copy as Layout, copy.find((it) => it.i === id)!, to.x, to.y, true, false, 'vertical', cols, false)
  return [...verticalCompactor.compact(moved, cols)] as T[]
}
