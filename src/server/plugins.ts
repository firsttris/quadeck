// Plugins on disk: <plugins dir>/<name>/plugin.json, switched on per plugin (settings). The
// server fetches each widget's data on its interval and keeps the last result; the browser only
// gets the finished rows. Scripts run as the web app's own user and never as root.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { localeOf } from '~/shared/i18n'
import { PLUGIN_DIR_NAME, type PluginData, type PluginInfo, type PluginManifest, type PluginWidget, parseManifest, widgetRows } from '~/shared/plugins'
import { config } from './config'
import { getSetting, setSetting } from './settings'

const KEY = 'plugins.enabled'
const MAX_BYTES = 512 * 1024
const TIMEOUT_MS = 10_000

/** Where plugins live: QUADECK_PLUGINS_DIR, the demo data's plugins, or <data dir>/plugins. */
export function pluginsDir(): string {
  const env = process.env.QUADECK_PLUGINS_DIR?.trim()
  if (env) return env
  const fx = config().fixturesDir
  if (fx && existsSync(join(fx, 'plugins'))) return join(fx, 'plugins')
  return join(config().dataDir, 'plugins')
}

const enabledSet = () => new Set(getSetting<string[]>(KEY) ?? [])

export function listPlugins(): PluginInfo[] {
  const dir = pluginsDir()
  if (!existsSync(dir)) return []
  const on = enabledSet()
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && PLUGIN_DIR_NAME.test(d.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((d) => {
      try {
        return { dir: d.name, manifest: readManifest(d.name), enabled: on.has(d.name) }
      } catch (e) {
        return { dir: d.name, error: (e as Error).message, enabled: false }
      }
    })
}

function readManifest(name: string): PluginManifest {
  const file = join(pluginsDir(), name, 'plugin.json')
  if (!existsSync(file)) throw new Error('plugin.json is missing')
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`plugin.json is not valid JSON: ${(e as Error).message}`)
  }
  return parseManifest(raw)
}

export function setPluginEnabled(name: string, enabled: boolean) {
  if (!PLUGIN_DIR_NAME.test(name) || !existsSync(join(pluginsDir(), name))) throw new Error('unknown plugin')
  if (enabled) readManifest(name) // a broken plugin cannot be switched on
  const on = enabledSet()
  if (enabled) on.add(name)
  else on.delete(name)
  setSetting(KEY, [...on].sort())
  for (const k of cache.keys()) if (k.startsWith(`${name}/`)) cache.delete(k)
}

/** A file inside the plugin folder, links resolved; anything that points outside is refused. */
function inside(plugin: string, rel: string): string {
  const base = realpathSync(join(pluginsDir(), plugin))
  const full = realpathSync(join(base, rel))
  if (!full.startsWith(base + sep)) throw new Error(`${rel} is outside the plugin folder`)
  return full
}

async function readSource(plugin: string, w: PluginWidget): Promise<unknown> {
  const s = w.source
  if (s.kind === 'http') {
    const r = await fetch(s.url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' }, redirect: 'follow' })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const text = await r.text()
    if (text.length > MAX_BYTES) throw new Error('answer too large')
    return JSON.parse(text)
  }
  const file = inside(plugin, s.path)
  if (s.kind === 'file') {
    if (statSync(file).size > MAX_BYTES) throw new Error('file too large')
    return JSON.parse(readFileSync(file, 'utf8'))
  }
  // exec: never with root rights. The normal install runs the web app as its own user.
  if (process.getuid?.() === 0) throw new Error('scripts only run when Quadeck does not run as root')
  const proc = Bun.spawn([file], { cwd: join(pluginsDir(), plugin), stdout: 'pipe', stderr: 'pipe', stdin: 'ignore', env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8' } })
  const timer = setTimeout(() => proc.kill(), TIMEOUT_MS)
  try {
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
    if (code !== 0) throw new Error(err.trim().split('\n').at(-1) || `exit ${code}`)
    if (out.length > MAX_BYTES) throw new Error('output too large')
    return JSON.parse(out)
  } finally {
    clearTimeout(timer)
  }
}

const cache = new Map<string, { data: PluginData; until: number; pending?: Promise<PluginData> }>()

/** The rows of one widget, from the cache while it is fresh (the widget's own interval). */
export async function pluginData(plugin: string, widget: string, lang?: 'de' | 'en'): Promise<PluginData> {
  if (!enabledSet().has(plugin)) throw new Error('plugin is switched off')
  const w = readManifest(plugin).widgets.find((x) => x.id === widget)
  if (!w) throw new Error('unknown widget')
  const key = `${plugin}/${widget}/${lang ?? ''}`
  const hit = cache.get(key)
  const now = Date.now()
  if (hit && hit.until > now) return hit.data
  if (hit?.pending) return hit.pending
  const pending = readSource(plugin, w)
    .then((data): PluginData => ({ rows: widgetRows(w, data, localeOf(lang)), at: Date.now() }))
    .catch((e: Error): PluginData => ({ rows: hit?.data.rows ?? [], at: hit?.data.at ?? 0, error: e.message }))
    .then((data) => {
      cache.set(key, { data, until: Date.now() + (data.error ? Math.min(w.source.every, 30_000) : w.source.every) })
      return data
    })
  cache.set(key, { data: hit?.data ?? { rows: [], at: 0 }, until: 0, pending })
  return pending
}
