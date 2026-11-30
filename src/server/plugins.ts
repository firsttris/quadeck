// Plugins on disk: <plugins dir>/<name>/plugin.json, switched on per plugin (settings). The
// server fetches each widget's data on its interval and keeps the last result; the browser only
// gets the finished rows. Scripts run as the web app's own user and never as root.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { m } from '~/paraglide/messages'
import { localeOf, msg } from '~/shared/i18n'
import { PLUGIN_DIR_NAME, type PluginData, type PluginInfo, type PluginManifest, type PluginWidget, parseManifest, widgetRows } from '~/shared/plugins'
import { config } from './config'
import { readLimited } from './http'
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
  if (!PLUGIN_DIR_NAME.test(name) || !existsSync(join(pluginsDir(), name))) throw new Error(msg(m.plugins_error_unknown))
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
  if (!full.startsWith(base + sep)) throw new Error(msg(m.plugins_error_outside, { path: rel }))
  return full
}

async function readSource(plugin: string, w: PluginWidget): Promise<unknown> {
  const s = w.source
  if (s.kind === 'http') {
    // no redirects: the address in plugin.json is the one that was switched on
    const r = await fetch(s.url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' }, redirect: 'manual' })
    if (r.status >= 300 && r.status < 400) throw new Error(msg(m.plugins_error_redirect, { status: r.status }))
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    if (Number(r.headers.get('content-length')) > MAX_BYTES) throw new Error(msg(m.plugins_error_tooLarge, { what: 'HTTP' }))
    return JSON.parse(await readLimited(r.body, MAX_BYTES).catch(tooLarge('HTTP')))
  }
  const file = inside(plugin, s.path)
  if (s.kind === 'file') {
    if (statSync(file).size > MAX_BYTES) throw new Error(msg(m.plugins_error_tooLarge, { what: s.path }))
    return JSON.parse(readFileSync(file, 'utf8'))
  }
  // exec: never with root rights. The normal install runs the web app as its own user.
  if (process.getuid?.() === 0) throw new Error(msg(m.plugins_error_root))
  const proc = Bun.spawn([file], { cwd: join(pluginsDir(), plugin), stdout: 'pipe', stderr: 'pipe', stdin: 'ignore', env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8' } })
  // TERM after the timeout, KILL if it does not end
  const term = setTimeout(() => proc.kill('SIGTERM'), TIMEOUT_MS)
  const kill = setTimeout(() => proc.kill('SIGKILL'), TIMEOUT_MS + 2000)
  try {
    const [out, err, code] = await Promise.all([
      readLimited(proc.stdout, MAX_BYTES).catch((e) => {
        proc.kill('SIGKILL')
        return tooLarge(s.path)(e)
      }),
      readLimited(proc.stderr, 64 * 1024).catch(() => ''),
      proc.exited,
    ])
    if (code !== 0) throw new Error(err.trim().split('\n').at(-1) || `exit ${code}`)
    return JSON.parse(out)
  } finally {
    clearTimeout(term)
    clearTimeout(kill)
  }
}

const tooLarge =
  (what: string) =>
  (e: unknown): never => {
    throw (e as { status?: number }).status === 413 ? new Error(msg(m.plugins_error_tooLarge, { what })) : e
  }

const cache = new Map<string, { data: unknown; at: number; error?: string; until: number; pending?: Promise<void> }>()

/** The rows of one widget. The source is asked at most once per interval, whatever the language of the viewers. */
export async function pluginData(plugin: string, widget: string, lang?: 'de' | 'en'): Promise<PluginData> {
  if (!enabledSet().has(plugin)) throw new Error(msg(m.plugins_error_off))
  const w = readManifest(plugin).widgets.find((x) => x.id === widget)
  if (!w) throw new Error(msg(m.plugins_error_widget))
  const key = `${plugin}/${widget}`
  const now = Date.now()
  let hit = cache.get(key)
  if (!hit || (hit.until <= now && !hit.pending)) {
    const prev = hit
    const entry = { data: prev?.data, at: prev?.at ?? 0, error: prev?.error, until: Number.POSITIVE_INFINITY, pending: undefined as Promise<void> | undefined }
    entry.pending = readSource(plugin, w)
      .then((data) => {
        Object.assign(entry, { data, at: Date.now(), error: undefined, until: Date.now() + w.source.every })
      })
      .catch((e: Error) => {
        Object.assign(entry, { error: e.message, until: Date.now() + Math.min(w.source.every, 30_000) })
      })
      .finally(() => {
        entry.pending = undefined
      })
    cache.set(key, entry)
    hit = entry
  }
  if (hit.pending) await hit.pending
  const rows = hit.data === undefined ? [] : widgetRows(w, hit.data, localeOf(lang))
  return { rows, at: hit.at, ...(hit.error ? { error: hit.error } : {}) }
}
