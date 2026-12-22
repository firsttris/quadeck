import { describe, expect, it } from 'vitest'
import { closeGaps, packTiles, seedOrder, TILE_COLS, TILE_WIDTH, TILE_WIDTH_SMALL, tileBreakpoints } from '~/lib/tile-grid'
import type { GridItem } from '~/shared/layout'
import type { Service } from '~/shared/types'

const one = (i: string) => ({ i, w: 1, h: 1 })

describe('tile breakpoints', () => {
  it('give wide cards more columns, so a tile stays about as wide as its icon size asks', () => {
    for (const size of ['sm', 'md', 'lg'] as const) {
      const bps = tileBreakpoints(size)
      for (const width of [400, 800, 1200, 1770, 2400]) {
        const bp = Object.entries(bps)
          .sort((a, b) => b[1] - a[1])
          .find(([, min]) => width >= min)![0]
        const tile = width / TILE_COLS[bp]!
        // never narrower than the target (up to four columns the icons may move closer together)
        const small = TILE_COLS[bp]! <= 4
        expect(tile).toBeGreaterThanOrEqual(small ? TILE_WIDTH_SMALL[size] : TILE_WIDTH[size])
        // wider only on the smallest and the largest grid, and where five columns do not fit yet
        if (!small && bp !== 'eighteen') expect(tile).toBeLessThan(TILE_WIDTH[size] * 1.3)
      }
    }
  })

  it('a card of about 625 px (half a 1280 px window) still has room to widen a tile', () => {
    const bps = tileBreakpoints('md')
    const bp = Object.entries(bps)
      .sort((a, b) => b[1] - a[1])
      .find(([, min]) => 625 >= min)![0]
    expect(TILE_COLS[bp]).toBeGreaterThanOrEqual(5)
  })

  it('a 1770 px card at the medium size has more than 10 columns of at most 130 px', () => {
    const bps = tileBreakpoints('md')
    const bp = Object.entries(bps)
      .sort((a, b) => b[1] - a[1])
      .find(([, min]) => 1770 >= min)![0]
    expect(TILE_COLS[bp]).toBeGreaterThan(10)
    expect(1770 / TILE_COLS[bp]!).toBeLessThanOrEqual(130)
  })

  it('a phone fits four apps side by side at the medium size', () => {
    // 360 px screen, 16 px page margin and 10 px group padding on both sides
    expect(360 - 32 - 20).toBeGreaterThanOrEqual(tileBreakpoints('md').four!)
  })

  it('half of a phone fits two', () => {
    // 360 px screen, page margin, half of it without the 16 px gap, group padding
    expect((360 - 32 - 16) / 2 - 20).toBeGreaterThanOrEqual(tileBreakpoints('md').two!)
  })

  it('smaller icons make a denser grid', () => {
    expect(TILE_WIDTH.sm).toBeLessThan(TILE_WIDTH.md)
    expect(TILE_WIDTH.md).toBeLessThan(TILE_WIDTH.lg)
    expect(tileBreakpoints('sm').twelve).toBeLessThan(tileBreakpoints('lg').twelve!)
  })

  it('keeps the breakpoint names the server accepts (lowercase letters, at most 8)', () => {
    for (const bp of Object.keys(TILE_COLS)) expect(bp).toMatch(/^[a-z]{1,8}$/)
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
