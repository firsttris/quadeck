import { describe, expect, it } from 'vitest'
import { groupDefaults, PAGE_GRID, placeGroups, savedPage } from '~/lib/desktop-grid'
import { aloneGroup, GROUP_MAX, isAlone, visibleGroup } from '~/shared/groups'
import type { ServiceGroup } from '~/shared/types'

const group = (name: string, n: number) => ({ name, items: Array.from({ length: n }, (_, i) => ({ key: `${name}${i}` })) }) as unknown as ServiceGroup
const groups = [group('Media', 5), group('Home', 1), group('System', 1)]

const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

describe('groups in the page grid', () => {
  it('small groups lie side by side instead of costing a row each', () => {
    const at = groupDefaults(groups, [], 'lg')
    expect(at.map(({ i, x, w }) => ({ i, x, w }))).toEqual([
      { i: 'group:Media', x: 0, w: 4 },
      { i: 'group:Home', x: 4, w: 2 },
      { i: 'group:System', x: 6, w: 2 },
    ])
  })

  it('never overlap and never leave the grid, on any breakpoint and with folders', () => {
    const many = [group('A', 12), group('B', 1), group('C', 3), group('D', 7), group('E', 2), group('F', 20)]
    for (const folders of [[], ['group:A', 'group:C']])
      for (const cols of Object.values(PAGE_GRID.cols)) {
        const placed = placeGroups(many, folders, { x: 0, y: 0, w: cols })
        for (const [n, a] of placed.entries()) {
          expect(a.x + a.w).toBeLessThanOrEqual(cols)
          for (const b of placed.slice(n + 1)) expect(overlap(a, b)).toBe(false)
        }
      }
  })

  it('a folder and a single app take one cell', () => {
    const alone = group(aloneGroup('ct:x'), 1)
    for (const d of groupDefaults([group('Media', 5), alone], ['group:Media'], 'phone')) expect(d.w).toBe(1)
  })
})

describe('layouts saved before the groups were blocks', () => {
  const saved = {
    lg: [
      { i: 'services', x: 4, y: 6, w: 8, h: 0 },
      { i: 'cpu', x: 0, y: 0, w: 3, h: 5 },
    ],
    xs: [{ i: 'cpu', x: 0, y: 7, w: 1, h: 5 }],
  }

  it('the groups start inside the area of the old card, the widgets stay', () => {
    const { lg } = savedPage(saved, groups, [])
    expect(lg!.find((it) => it.i === 'cpu')).toEqual({ i: 'cpu', x: 0, y: 0, w: 3, h: 5 })
    expect(lg!.some((it) => it.i === 'services')).toBe(false)
    for (const it of lg!.filter((g) => g.i.startsWith('group:'))) {
      expect(it.x).toBeGreaterThanOrEqual(4)
      expect(it.x + it.w).toBeLessThanOrEqual(12)
      expect(it.y).toBeGreaterThanOrEqual(6)
    }
  })

  it('the single column of phones becomes four, the order stays; a new phone layout wins', () => {
    expect(savedPage(saved, groups, []).phone).toEqual([{ i: 'cpu', x: 0, y: 7, w: 4, h: 5 }])
    const own = [{ i: 'cpu', x: 2, y: 0, w: 2, h: 5 }]
    expect(savedPage({ ...saved, phone: own }, groups, []).phone).toEqual(own)
  })

  it('once groups were arranged, the old card no longer counts', () => {
    const mine = { i: 'group:Media', x: 9, y: 0, w: 3, h: 0 }
    expect(savedPage({ lg: [...saved.lg, mine] }, groups, []).lg).toEqual([saved.lg[1], mine])
  })
})

describe('apps on their own', () => {
  it('get a group nobody sees, short enough to be stored, different for every app', () => {
    const long = (n: number) => `quadlet:${'very-long-service-name-'.repeat(4)}${n}`
    expect(aloneGroup(long(1))).not.toBe(aloneGroup(long(2)))
    for (const key of ['ct:x', long(1), 'x'.repeat(39), 'x'.repeat(40)]) {
      expect(aloneGroup(key).length).toBeLessThanOrEqual(GROUP_MAX)
      expect(visibleGroup(aloneGroup(key))).toBe('')
    }
    expect(visibleGroup('Media')).toBe('Media')
    expect(isAlone({ name: '~x', items: [1] })).toBe(true)
    expect(isAlone({ name: '~x', items: [1, 2] })).toBe(false)
  })
})
