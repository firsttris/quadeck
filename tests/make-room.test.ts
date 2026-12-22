import { describe, expect, it } from 'vitest'
import { makeRoom } from '~/lib/make-room'
import type { GridItem } from '~/shared/layout'

/** One letter per cell, "." is empty: a tile spans all cells with its letter. */
function parse(...rows: string[]): GridItem[] {
  const out = new Map<string, GridItem>()
  rows.forEach((row, y) => {
    ;[...row].forEach((i, x) => {
      if (i === '.') return
      const it = out.get(i) ?? { i, x, y, w: 1, h: 1 }
      out.set(i, { ...it, w: x - it.x + 1, h: y - it.y + 1 })
    })
  })
  return [...out.values()]
}
function draw(items: GridItem[], cols: number): string[] {
  const rows = Array.from({ length: Math.max(...items.map((it) => it.y + it.h)) }, () => Array<string>(cols).fill('.'))
  for (const it of items)
    for (let y = it.y; y < it.y + it.h; y++)
      for (let x = it.x; x < it.x + it.w; x++) {
        expect(rows[y]![x]).toBe('.') // nothing lies on anything else
        rows[y]![x] = it.i
      }
  return rows.map((r) => r.join(''))
}
const drag = (rows: string[], i: string, x: number, y: number) => draw(makeRoom(parse(...rows), i, { x, y }, rows[0]!.length), rows[0]!.length)

describe('a dragged app: the others make room sideways', () => {
  it('to the right: those in between move into the place it left, nothing goes down', () => {
    expect(drag(['ABCD', 'EFGH'], 'A', 1, 0)).toEqual(['BACD', 'EFGH'])
    expect(drag(['ABCD', 'EFGH'], 'A', 3, 0)).toEqual(['BCDA', 'EFGH'])
  })

  it('to the left as well', () => {
    expect(drag(['ABCD', 'EFGH'], 'D', 0, 0)).toEqual(['DABC', 'EFGH'])
  })

  it('from another row: into a hole beside, else on from row to row', () => {
    expect(drag(['AB..', 'CD..'], 'D', 1, 0)).toEqual(['ADB.', 'C...'])
    expect(drag(['ABC', 'DEF'], 'E', 1, 0)).toEqual(['AEB', 'CDF'])
    expect(drag(['ABC', 'DEF'], 'B', 0, 1)).toEqual(['ACD', 'BEF'])
  })

  it('to an empty cell: nothing else moves', () => {
    expect(drag(['AB..'], 'A', 3, 0)).toEqual(['.B.A'])
  })

  it('wide apps trade places too', () => {
    expect(drag(['AABC'], 'A', 2, 0)).toEqual(['BCAA'])
    expect(drag(['ABB'], 'A', 2, 0)).toEqual(['BBA'])
  })
})

describe('dragged widgets', () => {
  it('trade places with their neighbour from half its width on', () => {
    const row = ['AAAABBBBCCCC', 'AAAABBBBCCCC']
    expect(drag(row, 'A', 1, 0)).toEqual(row)
    expect(drag(row, 'A', 3, 0)).toEqual(['BBBBAAAACCCC', 'BBBBAAAACCCC'])
  })

  it('one dragged down over another goes below it, the other does not dodge sideways', () => {
    expect(drag(['AA....', 'AA....', 'BB....', 'BB....'], 'A', 0, 2)).toEqual(['BB....', 'BB....', 'AA....', 'AA....'])
  })

  // the start page of a fresh install: tall apps on the left, small widgets in pairs on the right
  const start = [
    { i: 'apps', x: 0, y: 0, w: 8, h: 16 },
    { i: 'cpu', x: 8, y: 0, w: 2, h: 5 },
    { i: 'ram', x: 10, y: 0, w: 2, h: 5 },
    { i: 'temp', x: 8, y: 5, w: 2, h: 5 },
    { i: 'net', x: 10, y: 5, w: 2, h: 5 },
  ]
  const places = (id: string, x: number, y: number) => Object.fromEntries(makeRoom(start, id, { x, y }, 12).map((it) => [it.i, [it.x, it.y]]))

  it('trade places as well when the pointer is a row too low or too high', () => {
    expect(places('cpu', 10, 1)).toEqual({ apps: [0, 0], cpu: [10, 0], ram: [8, 0], temp: [8, 5], net: [10, 5] })
    expect(places('net', 8, 4)).toEqual({ apps: [0, 0], cpu: [8, 0], ram: [10, 0], temp: [10, 5], net: [8, 5] })
  })

  it('with no room on either side the others go down, the dragged one does not jump back', () => {
    const at = places('cpu', 0, 0)
    expect(at.cpu).toEqual([0, 0])
    expect(at.apps).toEqual([0, 5])
  })
})
