import { describe, expect, it } from 'vitest'
import { PAGE_GRID } from '~/lib/desktop-grid'
import { closeGaps, GROUP_PADDING, groupHeight, packTiles, seedOrder, TILE_COLS, tileBreakpoint } from '~/lib/tile-grid'
import type { GridItem } from '~/shared/layout'
import type { Service } from '~/shared/types'

const one = (i: string) => ({ i, w: 1, h: 1 })

describe('columns of a group', () => {
  const cols = (width: number, column: number, size: 'sm' | 'md' | 'lg' = 'md') => TILE_COLS[tileBreakpoint(width, column, size)]!

  const GAP = PAGE_GRID.margin[0]
  const inside = (group: number) => group - 2 * GROUP_PADDING

  it('are those it covers on the desktop, so apps are equally far apart in every group', () => {
    // from one column to the next, from a tablet up to a very wide screen
    for (const column of [102, 118, 134, 141])
      for (let n = 1; n <= 28; n++)
        for (const size of ['sm', 'md', 'lg'] as const) {
          expect(cols(inside(n * column - GAP), column, size)).toBe(n)
        }
  })

  it('four fit side by side on a phone, two on half of it; large icons need more room', () => {
    const column = (360 - 32 + GAP) / 4
    expect(cols(inside(360 - 32), column)).toBe(4)
    expect(cols(inside((360 - 32 - GAP) / 2), column)).toBe(2)
    expect(cols(inside(360 - 32), column, 'lg')).toBe(3)
  })

  it('has breakpoint names the server accepts (lowercase letters, at most 8), one for each number', () => {
    for (const bp of Object.keys(TILE_COLS)) expect(bp).toMatch(/^[a-z]{1,8}$/)
    expect(Object.values(TILE_COLS)).toEqual(Array.from({ length: 28 }, (_, n) => n + 1))
    expect(Math.max(...Object.values(PAGE_GRID.cols))).toBe(28)
  })
})

describe('height of a group', () => {
  // in rows of the desktop, like EditableGrid counts them
  const rows = (n: number) => Math.ceil((groupHeight(n, false) + PAGE_GRID.margin[1]) / (PAGE_GRID.rowHeight + PAGE_GRID.margin[1]))

  it('groups one below the other end where one with a row more than they have together ends', () => {
    for (let a = 1; a <= 5; a++) for (let b = 1; b <= 5; b++) expect(rows(a) + rows(b)).toBe(rows(a + b + 1))
  })

  it('a phone saves the room', () => {
    expect(groupHeight(1, true)).toBeLessThan(groupHeight(1, false) - 40)
  })
})

describe('packTiles', () => {
  it('fills rows from the left, in order', () => {
    expect(packTiles(['a', 'b', 'c', 'd', 'e'].map(one), 3)).toEqual([
      { i: 'a', x: 0, y: 0, w: 1, h: 1 },
      { i: 'b', x: 1, y: 0, w: 1, h: 1 },
      { i: 'c', x: 2, y: 0, w: 1, h: 1 },
      { i: 'd', x: 0, y: 1, w: 1, h: 1 },
      { i: 'e', x: 1, y: 1, w: 1, h: 1 },
    ])
  })

  it('places a big tile where it fits and fills the holes next to it with the following ones', () => {
    const out = packTiles([{ i: 'big', w: 2, h: 2 }, one('a'), one('b'), one('c')], 3)
    expect(out).toEqual([
      { i: 'big', x: 0, y: 0, w: 2, h: 2 },
      { i: 'a', x: 2, y: 0, w: 1, h: 1 },
      { i: 'b', x: 2, y: 1, w: 1, h: 1 },
      { i: 'c', x: 0, y: 2, w: 1, h: 1 },
    ])
  })

  it('narrows a tile that is wider than the grid', () => {
    expect(packTiles([{ i: 'a', w: 5, h: 1 }], 3)).toEqual([{ i: 'a', x: 0, y: 0, w: 3, h: 1 }])
  })

  it('handles an empty list', () => {
    expect(packTiles([], 4)).toEqual([])
  })
})

describe('closeGaps', () => {
  it('moves tiles left and up into the holes, keeping their reading order', () => {
    // a . b
    // . c .
    const out = closeGaps(
      [
        { i: 'c', x: 1, y: 1, w: 1, h: 1 },
        { i: 'a', x: 0, y: 0, w: 1, h: 1 },
        { i: 'b', x: 2, y: 0, w: 1, h: 1 },
      ],
      3,
    )
    expect(out).toEqual([
      { i: 'a', x: 0, y: 0, w: 1, h: 1 },
      { i: 'b', x: 1, y: 0, w: 1, h: 1 },
      { i: 'c', x: 2, y: 0, w: 1, h: 1 },
    ])
  })
})

describe('seedOrder', () => {
  const keys = ['a', 'b', 'c', 'd']

  it('without a saved layout keeps the given order', () => {
    expect(seedOrder(keys, {})).toEqual(keys.map(one))
  })

  it('takes the reading order and sizes of the widest saved grid; tiles it does not know go last', () => {
    const saved = {
      md: [
        { i: 'a', x: 0, y: 0, w: 1, h: 1 },
        { i: 'b', x: 1, y: 0, w: 1, h: 1 },
      ],
      lg: [
        { i: 'c', x: 0, y: 0, w: 2, h: 1 },
        { i: 'a', x: 5, y: 0, w: 1, h: 1 },
        { i: 'b', x: 1, y: 3, w: 1, h: 1 },
      ],
    }
    expect(seedOrder(keys, saved)).toEqual([{ i: 'c', w: 2, h: 1 }, one('a'), one('b'), one('d')])
  })

  it('ignores saved entries of tiles that are gone', () => {
    expect(seedOrder(['a'], { lg: [{ i: 'gone', x: 0, y: 0, w: 1, h: 1 }] })).toEqual([one('a')])
  })
})

describe('close gaps after a tile left the group', () => {
  it('keeps the order the grid shows: a grid without visible holes stays as it is', async () => {
    const { verticalCompactor } = await import('react-grid-layout/core')
    const { groupLayout } = await import('~/components/Apps')
    // Saved at 3 columns (xs): A X Y / P Q. Then X leaves the group (hidden, removed or moved to
    // another group); the grid compacts vertically and shows A Q Y / P, without any hole.
    const saved = {
      xs: [
        { i: 'A', x: 0, y: 0, w: 1, h: 1 },
        { i: 'X', x: 1, y: 0, w: 1, h: 1 },
        { i: 'Y', x: 2, y: 0, w: 1, h: 1 },
        { i: 'P', x: 0, y: 1, w: 1, h: 1 },
        { i: 'Q', x: 1, y: 1, w: 1, h: 1 },
      ],
    }
    const items = ['A', 'Y', 'P', 'Q'].map((key) => ({ key }) as Service)
    const shown = (l: GridItem[]) => [...verticalCompactor.compact(l, 3)].sort((a, b) => a.y - b.y || a.x - b.x).map((it) => it.i)
    const before = groupLayout(items, 'xs', saved)
    expect(shown(before)).toEqual(['A', 'Q', 'Y', 'P'])
    // what "Close gaps" saves for this group
    expect(shown(closeGaps(before, 3))).toEqual(['A', 'Q', 'Y', 'P'])
  })
})

describe('seed order after a tile left the group', () => {
  it('a new breakpoint starts with the order the arranged grid shows', () => {
    // lg (10 columns) saved as A X Y / P Q at the left; X has left the group, so lg shows A Q Y / P.
    const saved = {
      lg: [
        { i: 'A', x: 0, y: 0, w: 1, h: 1 },
        { i: 'X', x: 1, y: 0, w: 8, h: 1 },
        { i: 'Y', x: 9, y: 0, w: 1, h: 1 },
        { i: 'P', x: 0, y: 1, w: 1, h: 1 },
        { i: 'Q', x: 1, y: 1, w: 1, h: 1 },
      ],
    }
    expect(seedOrder(['A', 'Y', 'P', 'Q'], saved).map((it) => it.i)).toEqual(['A', 'Q', 'Y', 'P'])
  })
})
