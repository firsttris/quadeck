import { describe, expect, it } from 'vitest'
import { formatValue, parseEvery, parseManifest, pick, widgetRows } from '~/shared/plugins'

const manifest = {
  name: 'USV',
  widgets: [
    {
      id: 'status',
      source: { file: './status.json', every: '2m' },
      fields: [
        { label: 'Akku', value: '$.battery.charge', format: 'percent', meter: true },
        { label: 'Laufzeit', value: '$.battery.runtime', format: 'number', unit: 'min' },
        { label: 'Fehlt', value: '$.nope' },
      ],
    },
    { id: 'events', source: { http: 'http://ups.lan/events' }, view: 'list', list: { items: '$.events', label: '$.text', value: '$.when', max: 2 } },
  ],
}

describe('plugins', () => {
  it('reads a manifest and fills in what is left out', () => {
    const p = parseManifest(manifest)
    expect(p.version).toBe('0.0.0')
    expect(p.widgets[0]).toMatchObject({ id: 'status', title: 'USV', view: 'stats', source: { kind: 'file', path: 'status.json', every: 120_000 } })
    expect(p.widgets[1]).toMatchObject({ view: 'list', source: { kind: 'http', url: 'http://ups.lan/events', every: 60_000 }, list: { max: 2, format: 'text' } })
  })

  it('refuses what could reach outside the plugin or is not a widget', () => {
    const w =
      (source: unknown, rest: object = { fields: [{ label: 'a', value: '$.a' }] }) =>
      () =>
        parseManifest({ name: 'x', widgets: [{ id: 'w', source, ...rest }] })
    expect(w({ file: '../etc/passwd' })).toThrow(/inside the plugin folder/)
    expect(w({ exec: '/bin/sh' })).toThrow(/inside the plugin folder/)
    expect(w({ file: '.hidden/x.json' })).toThrow(/inside the plugin folder/)
    expect(w({ http: 'file:///etc/passwd' })).toThrow(/only http/)
    expect(w({})).toThrow(/needs "http", "file" or "exec"/)
    expect(w({ file: 'a.json' }, { fields: [] })).toThrow(/fields/)
    expect(w({ file: 'a.json' }, { fields: [{ label: 'a', value: 'a.b' }] })).toThrow(/"label" and "value"/)
    expect(() => parseManifest({ name: 'x', widgets: [{ id: 'Bad Id', source: { file: 'a.json' } }] })).toThrow(/"id"/)
    expect(() => parseManifest({ widgets: [] })).toThrow(/name/)
  })

  it('follows JSON paths', () => {
    const d = { a: { b: [{ c: 1 }, { c: 2 }] }, 'x-y': 3 }
    expect(pick(d, '$')).toBe(d)
    expect(pick(d, '$.a.b[1].c')).toBe(2)
    expect(pick(d, '$.x-y')).toBe(3)
    expect(pick(d, '$.a.z.c')).toBeUndefined()
    expect(pick(d, '$.a.b.c')).toBeUndefined()
  })

  it('formats values in the viewer language', () => {
    expect(formatValue(12.345, 'number', 'de-DE')).toBe('12,35')
    expect(formatValue(41, 'number', 'de-DE', 'min')).toBe('41 min')
    expect(formatValue(17.44, 'percent', 'en-GB')).toBe('17 %')
    expect(formatValue(3.2, 'percent', 'de-DE')).toBe('3,2 %')
    expect(formatValue(5 * 1024 ** 3, 'bytes', 'de-DE')).toBe('5 GiB')
    expect(formatValue(undefined, 'number', 'de-DE')).toBe('–')
    expect(formatValue('ok', 'number', 'de-DE')).toBe('ok')
  })

  it('turns data into the rows of a widget', () => {
    const [stats, list] = parseManifest(manifest).widgets
    expect(widgetRows(stats!, { battery: { charge: 87, runtime: 41 } }, 'de-DE')).toEqual([
      { label: 'Akku', value: '87 %', meter: 0.87 },
      { label: 'Laufzeit', value: '41 min' },
      { label: 'Fehlt', value: '–' },
    ])
    const events = {
      events: [
        { text: 'a', when: 'Mo' },
        { text: 'b', when: 'Di' },
        { text: 'c', when: 'Mi' },
      ],
    }
    expect(widgetRows(list!, events, 'de-DE')).toEqual([
      { label: 'a', value: 'Mo' },
      { label: 'b', value: 'Di' },
    ])
    expect(widgetRows(list!, { events: 'no list' }, 'de-DE')).toEqual([])
  })

  it('reads intervals with a floor of ten seconds', () => {
    expect(parseEvery('30s')).toBe(30_000)
    expect(parseEvery('5m')).toBe(300_000)
    expect(parseEvery(2)).toBe(10_000)
    expect(parseEvery('soon')).toBe(60_000)
  })
})
