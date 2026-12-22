import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { config } from './config'

const ALLOWED = ['image/x-icon', 'image/vnd.microsoft.icon', 'image/png', 'image/gif', 'image/jpeg', 'image/webp', 'image/svg+xml']
const MAX_BYTES = 256 * 1024
const MISS_MS = 3600_000
/** Icons linked from the start page that are tried, before /favicon.svg and /favicon.ico. */
const MAX_LINKS = 4
const misses = new Map<string, number>()
const found = new Set<string>()
const pending = new Map<string, Promise<Favicon | undefined>>()

type Favicon = { data: Uint8Array; type: string }

async function readCapped(res: Response, max: number): Promise<Uint8Array | undefined> {
  const len = Number(res.headers.get('content-length'))
  if (len > max) {
    await res.body?.cancel()
    return undefined
  }
  const reader = res.body?.getReader()
  if (!reader) return undefined
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > max) {
      await reader.cancel()
      return undefined
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

/**
 * GET without following redirects (a service cannot bounce the request to other internal hosts),
 * 5 s, max 256 KiB, only the given Content-Types.
 */
async function get(url: string, types: string[]): Promise<Favicon | undefined> {
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000), tls: { rejectUnauthorized: false } } as RequestInit)
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    if (!res.ok || !types.includes(type)) {
      await res.body?.cancel()
      return undefined
    }
    const data = await readCapped(res, MAX_BYTES)
    return data?.length ? { data, type } : undefined
  } catch {
    return undefined
  }
}

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }
const decode = (s: string) => s.replace(/&(amp|quot|apos|lt|gt);/gi, (_, e: string) => ENTITIES[e.toLowerCase()]!)

/** hrefs of <link rel="icon" | "shortcut icon" | "apple-touch-icon"> in document order, icons before touch icons. */
function attrsOf(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const a of tag.matchAll(/([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) {
    const name = a[1]!.toLowerCase()
    if (!(name in attrs)) attrs[name] = decode(a[2] ?? a[3] ?? a[4] ?? '')
  }
  return attrs
}

/** href of the first <base> with one (relative links resolve against it, as in the browser). */
export function baseHref(html: string): string | undefined {
  for (const [tag] of html.matchAll(/<base\b[^>]*>/gi)) {
    const href = attrsOf(tag).href?.trim()
    if (href) return href
  }
  return undefined
}

export function iconLinks(html: string): string[] {
  const icons: string[] = []
  const touch: string[] = []
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attrsOf(tag)
    const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/)
    const href = attrs.href?.trim()
    if (!href) continue
    if (rel.includes('icon')) icons.push(href)
    else if (rel.includes('apple-touch-icon')) touch.push(href)
  }
  return [...icons, ...touch]
}

/** Where the icon may be: what the start page links to (same origin as the service only), then /favicon.svg and /favicon.ico. */
async function candidates(url: string): Promise<string[]> {
  const origin = new URL(url).origin
  const page = await get(url, ['text/html', 'application/xhtml+xml'])
  const html = page ? new TextDecoder().decode(page.data) : ''
  let base = url
  try {
    const b = baseHref(html)
    if (b) base = new URL(b, url).toString()
  } catch {
    // an invalid <base> is ignored, as by the browser
  }
  const linked = page
    ? iconLinks(html).flatMap((h) => {
        try {
          const u = new URL(h, base)
          return u.origin === origin ? [u.toString()] : []
        } catch {
          return []
        }
      })
    : []
  return [...new Set([...linked.slice(0, MAX_LINKS), new URL('/favicon.svg', url).toString(), new URL('/favicon.ico', url).toString()])]
}

const idOf = (key: string, url: string) => new Bun.CryptoHasher('sha256').update(`${key}\n${url}`).digest('hex').slice(0, 32)

/**
 * Whether the icon of a service is known: true when found, false when the last try failed and has
 * not expired yet (an hour), undefined when nobody has looked yet (in this process).
 */
export function faviconKnown(key: string, url: string): boolean | undefined {
  const id = idOf(key, url)
  if (found.has(id)) return true
  return (misses.get(id) ?? 0) > Date.now() ? false : undefined
}

/**
 * Fetches the icon of a known service once and caches it on disk: the icon its start page links
 * to, else /favicon.svg, else /favicon.ico. Only the service's own origin is asked, and only image
 * types by Content-Type are kept (an SVG is served so that it cannot run anything, see
 * faviconHeaders). A miss is remembered for an hour; calls at the same time share one try. Cache key
 * includes the URL.
 */
export function faviconFor(key: string, url: string): Promise<Favicon | undefined> {
  const id = idOf(key, url)
  const dir = join(config().dataDir, 'icons', 'favicons')
  // v2: the cache of the /favicon.ico-only version was keyed by that URL
  const file = join(dir, `v2-${id}`)
  if (existsSync(file) && existsSync(`${file}.type`)) {
    found.add(id)
    return Promise.resolve({ data: readFileSync(file), type: readFileSync(`${file}.type`, 'utf8') })
  }
  if ((misses.get(id) ?? 0) > Date.now()) return Promise.resolve(undefined)
  const running = pending.get(id)
  if (running) return running
  const p = (async () => {
    try {
      for (const target of await candidates(url)) {
        const f = await get(target, ALLOWED)
        if (!f) continue
        mkdirSync(dir, { recursive: true })
        writeFileSync(file, f.data)
        writeFileSync(`${file}.type`, f.type)
        found.add(id)
        misses.delete(id)
        return f
      }
    } catch {
      // an invalid URL counts as a miss
    }
    found.delete(id)
    misses.set(id, Date.now() + MISS_MS)
    return undefined
  })().finally(() => pending.delete(id))
  pending.set(id, p)
  return p
}

/** Only ever shown through <img>: no scripts, nothing loaded from elsewhere, sandboxed if opened directly. */
export function faviconHeaders(type: string): Record<string, string> {
  return {
    'content-type': type,
    'cache-control': 'private, max-age=86400',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'x-content-type-options': 'nosniff',
  }
}
