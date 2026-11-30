// Plugins: a folder per plugin under <data dir>/plugins with a plugin.json. A plugin brings
// widgets for the start page. Each widget names where its data comes from (an HTTP JSON
// endpoint, a JSON file in the plugin folder, or a program in the plugin folder that prints JSON)
// and how to show it (a few values, or a list). No plugin code runs in the browser: the server
// fetches the data and the UI draws it with its own components. Pure code, no I/O.

export const PLUGIN_DIR_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/
const WIDGET_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/
/** A path inside the plugin folder: relative, no "..", no hidden parts. */
const LOCAL_PATH = /^(\.\/)?(?!\/)(?!.*(^|\/)\.)[\w./-]{1,200}$/

export type PluginFormat = 'text' | 'number' | 'percent' | 'bytes'
export type PluginSource = { kind: 'http'; url: string; every: number } | { kind: 'file'; path: string; every: number } | { kind: 'exec'; path: string; every: number }

export interface PluginField {
  label: string
  /** JSON path into the data: $.a.b[0].c */
  value: string
  format: PluginFormat
  /** A bar under the value: the value is a share (0–1, or 0–100 with format "percent"). */
  meter: boolean
  unit?: string
}

export interface PluginWidget {
  id: string
  title: string
  source: PluginSource
  view: 'stats' | 'list'
  fields: PluginField[]
  /** view "list": where the items are, and what of each item to show. */
  list?: { items: string; label: string; value?: string; format: PluginFormat; max: number }
}

export interface PluginManifest {
  name: string
  version: string
  description?: string
  widgets: PluginWidget[]
}

/** What the UI gets for one plugin: its folder, its manifest (or why it cannot be read), whether it is on. */
export interface PluginInfo {
  dir: string
  manifest?: PluginManifest
  error?: string
  enabled: boolean
}

/** A widget's data, already picked and formatted on the server. */
export interface PluginData {
  rows: { label: string; value: string; meter?: number }[]
  at: number
  error?: string
}

/** "30s", "5m", "1h" (or a number of seconds) → milliseconds; at least 10 s, default 60 s. */
export function parseEvery(v: unknown): number {
  const raw = typeof v === 'number' ? `${v}s` : typeof v === 'string' ? v.trim() : ''
  const mm = /^(\d{1,5})\s*(s|m|h)?$/.exec(raw)
  if (!mm) return 60_000
  const n = Number(mm[1]) * (mm[2] === 'h' ? 3_600_000 : mm[2] === 'm' ? 60_000 : 1000)
  return Math.max(10_000, Math.min(n, 24 * 3_600_000))
}

const FORMATS: PluginFormat[] = ['text', 'number', 'percent', 'bytes']
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined)

/** Checks a plugin.json. Throws an Error with an English, human-readable reason. */
export function parseManifest(raw: unknown): PluginManifest {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const name = str(o.name, 80)
  if (!name) throw new Error('"name" is missing')
  const version = str(o.version, 40) ?? '0.0.0'
  const widgets = Array.isArray(o.widgets) ? o.widgets : []
  if (!widgets.length) throw new Error('"widgets" is empty')
  if (widgets.length > 20) throw new Error('more than 20 widgets')
  const seen = new Set<string>()
  return {
    name,
    version,
    description: str(o.description, 300),
    widgets: widgets.map((w, i) => {
      const x = (w && typeof w === 'object' ? w : {}) as Record<string, unknown>
      const id = typeof x.id === 'string' && WIDGET_ID.test(x.id) ? x.id : undefined
      if (!id) throw new Error(`widget ${i + 1}: "id" must be lower case letters, digits, - or _`)
      if (seen.has(id)) throw new Error(`widget "${id}" appears twice`)
      seen.add(id)
      return { id, title: str(x.title, 80) ?? name, source: parseSource(id, x.source), ...parseView(id, x) }
    }),
  }
}

function parseSource(id: string, raw: unknown): PluginSource {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const every = parseEvery(s.every)
  if (typeof s.http === 'string') {
    let u: URL
    try {
      u = new URL(s.http)
    } catch {
      throw new Error(`widget "${id}": "source.http" is not a URL`)
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(`widget "${id}": only http and https`)
    return { kind: 'http', url: u.toString(), every }
  }
  for (const kind of ['file', 'exec'] as const) {
    const p = s[kind]
    if (typeof p === 'string') {
      if (!LOCAL_PATH.test(p) || p.split('/').includes('..')) throw new Error(`widget "${id}": "source.${kind}" must be a path inside the plugin folder`)
      return { kind, path: p.replace(/^\.\//, ''), every }
    }
  }
  throw new Error(`widget "${id}": "source" needs "http", "file" or "exec"`)
}

function parseView(id: string, x: Record<string, unknown>): Pick<PluginWidget, 'view' | 'fields' | 'list'> {
  if (x.view === 'list') {
    const l = (x.list && typeof x.list === 'object' ? x.list : {}) as Record<string, unknown>
    const items = path(l.items)
    const label = path(l.label)
    if (!items || !label) throw new Error(`widget "${id}": "list" needs "items" and "label" paths`)
    return { view: 'list', fields: [], list: { items, label, value: path(l.value), format: format(l.format), max: Math.min(50, Math.max(1, Number(l.max) || 8)) } }
  }
  const fields = Array.isArray(x.fields) ? x.fields : []
  if (!fields.length || fields.length > 12) throw new Error(`widget "${id}": 1 to 12 "fields"`)
  return {
    view: 'stats',
    fields: fields.map((f, i) => {
      const y = (f && typeof f === 'object' ? f : {}) as Record<string, unknown>
      const label = str(y.label, 60)
      const value = path(y.value)
      if (!label || !value) throw new Error(`widget "${id}", field ${i + 1}: "label" and "value" are needed`)
      return { label, value, format: format(y.format), meter: y.meter === true, unit: str(y.unit, 12) }
    }),
  }
}

const format = (v: unknown): PluginFormat => (FORMATS.includes(v as PluginFormat) ? (v as PluginFormat) : 'text')
const path = (v: unknown) => (typeof v === 'string' && /^\$(\.[\w-]+|\[\d+\])*$/.test(v.trim()) ? v.trim() : undefined)

/** Follows a JSON path ($, $.a, $.a.b[0].c) through data; undefined when a step is missing. */
export function pick(data: unknown, p: string): unknown {
  let cur: unknown = data
  for (const [, key, index] of p.slice(1).matchAll(/\.([\w-]+)|\[(\d+)\]/g)) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = index !== undefined ? (Array.isArray(cur) ? cur[Number(index)] : undefined) : (cur as Record<string, unknown>)[key!]
  }
  return cur
}

/** A value as text for the widget, in the viewer's number format. */
export function formatValue(v: unknown, f: PluginFormat, locale: string, unit?: string): string {
  if (v === undefined || v === null || v === '') return '–'
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : undefined
  const tail = unit ? ` ${unit}` : ''
  if (f === 'text' || n === undefined) return `${typeof v === 'object' ? JSON.stringify(v) : String(v)}${tail}`
  if (f === 'percent') return `${new Intl.NumberFormat(locale, { maximumFractionDigits: n < 10 ? 1 : 0 }).format(n)} %`
  if (f === 'bytes') {
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
    let x = n
    let i = 0
    while (Math.abs(x) >= 1024 && i < units.length - 1) {
      x /= 1024
      i++
    }
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: x < 10 && i ? 1 : 0 }).format(x)} ${units[i]}`
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n)}${tail}`
}

/** The rows a widget shows, from the data its source returned. */
export function widgetRows(w: PluginWidget, data: unknown, locale: string): PluginData['rows'] {
  if (w.view === 'list' && w.list) {
    const items = pick(data, w.list.items)
    if (!Array.isArray(items)) return []
    return items.slice(0, w.list.max).map((it) => ({
      label: String(pick(it, w.list!.label) ?? '–'),
      value: w.list!.value ? formatValue(pick(it, w.list!.value), w.list!.format, locale) : '',
    }))
  }
  return w.fields.map((f) => {
    const v = pick(data, f.value)
    const n = typeof v === 'number' ? v : Number(v)
    const meter = f.meter && Number.isFinite(n) ? Math.max(0, Math.min(1, f.format === 'percent' ? n / 100 : n)) : undefined
    return { label: f.label, value: formatValue(v, f.format, locale, f.unit), ...(meter !== undefined ? { meter } : {}) }
  })
}
