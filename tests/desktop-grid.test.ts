import { describe, expect, it } from 'vitest'
import { groupLayout } from '~/components/Apps'
import { mergeLayout } from '~/components/EditableGrid'
import { APPS, inPhoneDock, ownAppId, PHONE_HOME } from '~/lib/apps'
import { groupDefaults, ownAppDefaults, PAGE_GRID, placeGroups, savedPage } from '~/lib/desktop-grid'
import { shownLayout } from '~/lib/tile-grid'
import { aloneGroup, GROUP_MAX, isAlone, visibleGroup } from '~/shared/groups'
import type { GridItem } from '~/shared/layout'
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

  it('phones: small groups come in pairs, one without a neighbour is as wide as the screen', () => {
    const at = (gs: ServiceGroup[]) => groupDefaults(gs, [], 'phone').map(({ x, w }) => [x, w])
    expect(at([group('A', 1), group('B', 2)])).toEqual([
      [0, 2],
      [2, 2],
    ])
    expect(at([group('A', 1), group('B', 2), group('C', 1)])).toEqual([
      [0, 2],
      [2, 2],
      [0, 4],
    ])
    expect(at([group('A', 1)])).toEqual([[0, 4]])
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
    expect(savedPage(saved, groups, []).phone!.find((it) => it.i === 'cpu')).toMatchObject({ x: 0, w: 4, h: 5 })
    const own = [{ i: 'cpu', x: 2, y: 0, w: 2, h: 5 }, ...PHONE_HOME.map((a, x) => ({ i: ownAppId(a.id), x, y: 9, w: 1, h: 4 }))]
    expect(savedPage({ ...saved, phone: own }, groups, []).phone).toEqual(own)
  })

  it('once groups were arranged, the old card no longer counts', () => {
    const mine = { i: 'group:Media', x: 9, y: 0, w: 3, h: 0 }
    expect(savedPage({ lg: [...saved.lg, mine] }, groups, []).lg).toEqual([saved.lg[1], mine])
  })
})

describe('one of several desktops', () => {
  it("on a phone Quadeck's own apps are not made room for where they are not shown", () => {
    const phone = [
      { i: 'group:Media', x: 0, y: 0, w: 2, h: 0 },
      { i: 'cpu', x: 0, y: 8, w: 4, h: 5 },
    ]
    expect(savedPage({ phone }, [groups[0]!], [], ['group:Media', 'cpu']).phone).toEqual(phone)
  })

  it('one block that comes from an arranged desktop does not undo what was arranged here on a smaller screen', () => {
    const lg = [
      { i: 'note-b', x: 0, y: 0, w: 4, h: 5 },
      { i: 'note-a', x: 0, y: 5, w: 4, h: 5 },
    ]
    const cpu = { i: 'cpu', x: 2, y: 7, w: 2, h: 5 }
    const shown = ['note-a', 'note-b', 'cpu']
    const { xl } = savedPage({ lg, xl: [cpu] }, [], [], shown)
    expect(xl!.filter((it) => it.i !== 'cpu')).toEqual(savedPage({ lg }, [], [], shown).xl)
    expect(xl).toContainEqual(cpu)
  })
})

describe("Quadeck's own apps on phones", () => {
  const ids = PHONE_HOME.map((a) => ownAppId(a.id))

  it('every app is in the dock or on the start page, only on phones', () => {
    expect([...APPS.filter(inPhoneDock), ...PHONE_HOME].map((a) => a.id).sort()).toEqual(APPS.map((a) => a.id).sort())
    expect(ownAppDefaults(groups, [], 'phone').map((d) => [d.i, d.x])).toEqual(ids.map((i, x) => [i, x]))
    expect(ownAppDefaults(groups, [], 'md')).toEqual([])
    expect(ownAppDefaults(groups, [], 'lg')).toEqual([])
  })

  it('a saved phone layout without them gets their row below its last group, the widgets move down', () => {
    const phone = [
      { i: 'group:Media', x: 0, y: 0, w: 4, h: 0 },
      { i: 'group:Home', x: 0, y: 8, w: 2, h: 0 },
      { i: 'cpu', x: 0, y: 14, w: 4, h: 5 },
    ]
    const out = savedPage({ phone }, groups, []).phone!
    const y = (i: string) => out.find((it) => it.i === i)!.y
    expect(y('group:Home')).toBe(8)
    for (const id of ids) {
      expect(y(id)).toBeGreaterThan(8)
      expect(y(id) + 4).toBeLessThanOrEqual(y('cpu'))
    }
    // moved ones stay where they are
    expect(savedPage({ phone: out }, groups, []).phone).toEqual(out)
    expect(savedPage({}, groups, []).phone).toEqual([]) // nothing saved: the defaults
  })

  /** Row of each block as a phone shows it, everything pulled up as far as it goes. */
  const rows = (gs: ServiceGroup[], folders: string[], phone: GridItem[]) => {
    const defaults = [...groupDefaults(gs, folders, 'phone'), ...ownAppDefaults(gs, folders, 'phone'), { i: 'cpu', x: 0, y: 100, w: 4, h: 5 }]
    const shown = shownLayout(mergeLayout(defaults, savedPage({ phone }, gs, folders).phone, {}, PAGE_GRID), PAGE_GRID.cols.phone)
    return (id: string) => shown.find((it) => it.i === id)!.y
  }

  it('after folders and single apps they go on in the same row, in their order', () => {
    const [updates, network, terminal, settings] = ids as [string, string, string, string]
    const apps = [group('Media', 5), group('Home', 2)]
    const alone = group(aloneGroup('ct:x'), 1)
    const media = { i: 'group:Media', x: 0, y: 0, w: 4, h: 0 }
    const cpu = { i: 'cpu', x: 0, y: 14, w: 4, h: 5 }
    for (const phone of [[], [media, { i: 'group:Home', x: 0, y: 8, w: 1, h: 4 }, cpu]]) {
      const y = rows(apps, ['group:Home'], phone)
      expect([updates, network, terminal].map(y)).toEqual([0, 0, 0].map(() => y('group:Home')))
      expect(y(settings)).toBeGreaterThan(y('group:Home'))
      expect(y('cpu')).toBeGreaterThan(y(settings))
    }
    const y = rows([...apps, alone], ['group:Home'], [])
    expect([updates, network].map(y)).toEqual([0, 0].map(() => y('group:Home')))
    expect(y(terminal)).toBe(y(settings))
    expect(y(terminal)).toBeGreaterThan(y(updates))
  })

  it('a widget beside the last folder stays there, they start a row of their own', () => {
    const y = rows(
      [group('Media', 5), group('Home', 2)],
      ['group:Home'],
      [
        { i: 'group:Media', x: 0, y: 0, w: 4, h: 0 },
        { i: 'group:Home', x: 0, y: 8, w: 1, h: 4 },
        { i: 'cpu', x: 1, y: 8, w: 3, h: 4 },
      ],
    )
    expect(y('cpu')).toBe(y('group:Home'))
    expect(ids.map(y)).toEqual(ids.map(() => y(ids[0]!)))
    expect(y(ids[0]!)).toBeGreaterThan(y('cpu'))
  })

  it('a saved layout that ends with a small group: they still are one row below it', () => {
    const y = rows(
      [group('Media', 5), group('Home', 2)],
      [],
      [
        { i: 'group:Media', x: 0, y: 0, w: 4, h: 0 },
        { i: 'group:Home', x: 0, y: 8, w: 2, h: 0 },
        { i: 'cpu', x: 0, y: 14, w: 4, h: 5 },
      ],
    )
    expect(ids.map(y)).toEqual(ids.map(() => y(ids[0]!)))
    expect(y(ids[0]!)).toBeGreaterThan(y('group:Home'))
  })

  it('the place of a group that is gone or hidden does not count as the last one', () => {
    const y = rows(
      [group('Media', 5)],
      [],
      [
        { i: 'group:Media', x: 0, y: 0, w: 4, h: 0 },
        { i: 'cpu', x: 0, y: 8, w: 4, h: 5 },
        { i: 'group:Gone', x: 0, y: 13, w: 4, h: 0 },
      ],
    )
    for (const id of ids) expect(y(id)).toBeLessThan(y('cpu'))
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

describe('screens wider than a laptop', () => {
  const wide = Object.entries(PAGE_GRID.cols).filter(([, cols]) => cols > 12) as ['xl', number][]
  const cpu = { i: 'cpu', x: 8, y: 0, w: 4, h: 5 }
  const media = { i: 'group:Media', x: 0, y: 0, w: 4, h: 0 }

  it('get more columns, not wider ones', () => {
    expect(wide.length).toBeGreaterThan(2)
    for (const width of [960, 1624, 1864, 2504, 3384, 3784]) {
      const bp = Object.entries(PAGE_GRID.breakpoints).find(([, min]) => width >= min)![0] as 'lg'
      expect(width / PAGE_GRID.cols[bp]).toBeLessThan(150)
    }
  })

  it('start from the arrangement of the smaller screen: apps stay left, the widgets go to the right edge', () => {
    for (const [bp, cols] of wide) expect(savedPage({ lg: [media, cpu] }, groups, [])[bp]).toEqual([media, { ...cpu, x: cols - 4 }])
  })

  it('or in the middle when apps and widgets are mixed', () => {
    const above = { ...cpu, x: 0, y: 0, w: 12 }
    for (const [bp, cols] of wide) expect(savedPage({ lg: [above, media] }, groups, [])[bp]!.map((it) => it.x)).toEqual([(cols - 12) / 2, (cols - 12) / 2])
  })

  it('an arrangement of their own wins; the next wider screen starts from that one', () => {
    const own = [{ ...cpu, x: 5 }, media]
    const out = savedPage({ lg: [media, cpu], xl: own }, groups, [])
    expect(out.xl).toEqual(own)
    expect(out.xxl!.find((it) => it.i === 'cpu')!.x).toBe(5 + PAGE_GRID.cols.xxl - PAGE_GRID.cols.xl)
  })
})

describe('icons that were pulled bigger in an earlier version are one cell', () => {
  it('a folder and a single app: also the height', () => {
    const alone = group(aloneGroup('ct:x'), 1)
    const gs = [group('Media', 5), alone]
    const folders = ['group:Media']
    const lg = [
      { i: 'group:Media', x: 0, y: 0, w: 1, h: 9 },
      { i: `group:${alone.name}`, x: 2, y: 0, w: 3, h: 12 },
    ]
    const shown = mergeLayout(groupDefaults(gs, folders, 'lg'), savedPage({ lg }, gs, folders).lg, {}, PAGE_GRID)
    expect(shown.map((it) => [it.w, it.h])).toEqual([
      [1, 6],
      [1, 6],
    ])
  })

  it("Quadeck's own apps on phones", () => {
    const phone = PHONE_HOME.map((a, n) => ({ i: ownAppId(a.id), x: 0, y: n * 8, w: 2, h: 8 }))
    const shown = mergeLayout(ownAppDefaults([], [], 'phone'), savedPage({ phone }, [], []).phone, {}, PAGE_GRID)
    expect(shown.map((it) => [it.w, it.h])).toEqual(PHONE_HOME.map(() => [1, 4]))
  })

  it('an app that a group has not arranged yet does not bring its old size along', () => {
    const items = group('Media', 2).items
    const saved = { lg: [{ i: 'Media0', x: 0, y: 0, w: 2, h: 2 }], five: [{ i: 'Media1', x: 0, y: 0, w: 1, h: 1 }] }
    expect(groupLayout(items, 'five', saved).map((it) => [it.i, it.w, it.h])).toEqual([
      ['Media0', 1, 1],
      ['Media1', 1, 1],
    ])
  })
})
