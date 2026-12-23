// Finds pictures for the wallpaper at Wallhaven, Openverse and Wikimedia Commons (none needs a key)
// and fetches the chosen one. The browser only ever names a source and an id: which address belongs
// to it is remembered here, so nobody can make the server fetch anything else. Previews go through
// the server too, so the browser itself never talks to a source.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import { type FoundPicture, PICTURE_SOURCE_NAMES, PICTURE_SOURCES, type PictureCredit, type PictureResults, type PictureSource } from '~/shared/wallpapers'
import { HttpError } from './auth'
import { config } from './config'
import { readBytes, readLimited } from './http'
import { deleteSetting, getSetting, setSetting } from './settings'
import { pictureType, saveWallpaper, WALLPAPER_MAX } from './wallpaper'

/** A result with the addresses that stay on the server. */
export interface Hit extends FoundPicture {
  thumb: string
  full: string
}
interface Hits {
  items: Hit[]
  more: boolean
}

export const isSource = (v: unknown): v is PictureSource => typeof v === 'string' && (PICTURE_SOURCES as readonly string[]).includes(v)

const MIN_WIDTH = 1920
const PER_PAGE = 24
/** Openverse gives 20 results per page and 240 in all to those without an account. */
const OPENVERSE_PAGES = 12

// ---------- what the sources answer ----------

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [])

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
/** The text of a bit of HTML (Commons sends the author as a link). */
export function plain(html: unknown): string | undefined {
  const text = str(html)
    ?.replace(/<\/?(?:br|p|div|li|tr|td)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) => {
      const code = dec ? Number(dec) : hex ? Number.parseInt(hex, 16) : undefined
      if (code !== undefined) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
      return ENTITIES[String(name).toLowerCase()] ?? all
    })
    .replace(/\s+/g, ' ')
  return str(text)?.slice(0, 120)
}

/** An address on the public internet. */
export function isPublic(address: unknown): address is string {
  if (typeof address !== 'string' || !URL.canParse(address)) return false
  const { protocol, port, hostname, username } = new URL(address)
  return protocol === 'https:' && !port && !username && /\.[a-z][a-z0-9-]*$/i.test(hostname) && !/\.(local|localhost|internal|lan|home|arpa)$/i.test(hostname)
}

export function parseWallhaven(body: unknown): Hits {
  const { data, meta } = (body ?? {}) as { data?: unknown; meta?: { current_page?: number; last_page?: number } }
  const items = list(data).flatMap((p): Hit[] => {
    const id = str(p.id)
    const thumb = (p.thumbs as { large?: string } | undefined)?.large
    if (!id || p.purity !== 'sfw' || Number(p.file_size) > WALLPAPER_MAX || !isPublic(p.path) || !isPublic(thumb)) return []
    return [
      {
        source: 'wallhaven',
        id,
        title: `Wallhaven ${id}`,
        page: `https://wallhaven.cc/w/${encodeURIComponent(id)}`,
        width: Number(p.dimension_x) || 0,
        height: Number(p.dimension_y) || 0,
        thumb,
        full: p.path,
      },
    ]
  })
  return { items, more: Number(meta?.current_page) < Number(meta?.last_page) }
}

export function parseOpenverse(body: unknown, page: number): Hits {
  const { results, page_count } = (body ?? {}) as { results?: unknown; page_count?: number }
  const items = list(results).flatMap((p): Hit[] => {
    const id = str(p.id)
    if (!id || p.mature === true || Number(p.filesize) > WALLPAPER_MAX || !isPublic(p.url) || !isPublic(p.thumbnail) || !isPublic(p.foreign_landing_url)) return []
    if (p.width && Number(p.width) < MIN_WIDTH / 2) return [] // blurred as a wallpaper
    const kind = str(p.license)?.toUpperCase()
    const license = kind && (kind === 'CC0' || kind === 'PDM' ? kind : `CC ${kind} ${str(p.license_version) ?? ''}`.trim())
    return [
      {
        source: 'openverse',
        id,
        title: str(p.title) ?? 'Openverse',
        author: str(p.creator),
        license,
        page: p.foreign_landing_url,
        width: Number(p.width) || 0,
        height: Number(p.height) || 0,
        thumb: p.thumbnail,
        full: p.url,
      },
    ]
  })
  return { items, more: page < Math.min(Number(page_count) || 0, OPENVERSE_PAGES) }
}

export function parseCommons(body: unknown): Hits {
  const { query, continue: next } = (body ?? {}) as { query?: { pages?: unknown }; continue?: unknown }
  const pages = list(query?.pages).sort((a, b) => Number(a.index) - Number(b.index))
  const items = pages.flatMap((p): Hit[] => {
    const info = list(p.imageinfo)[0]
    const title = str(p.title)
    if (!info || !title || !/^image\/(jpeg|png|webp)$/.test(String(info.mime))) return []
    const { url, thumburl, descriptionurl } = info
    const width = Number(info.width) || 0
    const height = Number(info.height) || 0
    if (!isPublic(url) || !isPublic(thumburl) || !isPublic(descriptionurl) || width < MIN_WIDTH || width < height) return []
    // the originals can have 50 MB and more: a copy as wide as a 4K screen instead
    const copy = (px: number) => thumburl.replace(/\/\d+px-([^/]+)$/, `/${px}px-$1`)
    const full = width > 3840 ? copy(3840) : Number(info.size) > WALLPAPER_MAX / 2 ? copy(1920) : url
    const meta = (info.extmetadata ?? {}) as Record<string, { value?: unknown } | undefined>
    return [
      {
        source: 'commons',
        id: String(p.pageid),
        title: title.replace(/^File:/, '').replace(/\.\w+$/, ''),
        author: plain(meta.Artist?.value),
        license: plain(meta.LicenseShortName?.value),
        page: descriptionurl,
        width,
        height,
        thumb: thumburl,
        full,
      },
    ]
  })
  return { items, more: next !== undefined }
}

/** The address of a search. Without words: what is popular at Wallhaven, landscapes elsewhere. */
export function searchUrl(source: PictureSource, q: string, page: number): string {
  if (source === 'wallhaven') {
    // general pictures only, and only those that are safe for work
    const p = new URLSearchParams({ categories: '100', purity: '100', atleast: '1920x1080', ratios: 'landscape', page: String(page) })
    for (const [k, v] of q
      ? [
          ['q', q],
          ['sorting', 'favorites'],
        ]
      : [
          ['sorting', 'toplist'],
          ['topRange', '1M'],
        ])
      p.set(k!, v!)
    return `https://wallhaven.cc/api/v1/search?${p}`
  }
  if (source === 'openverse')
    return `https://api.openverse.org/v1/images/?${new URLSearchParams({ q: q || 'landscape', category: 'photograph', aspect_ratio: 'wide', size: 'large', mature: 'false', page_size: '20', page: String(page) })}`
  return `https://commons.wikimedia.org/w/api.php?${new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    generator: 'search',
    gsrnamespace: '6',
    gsrlimit: String(PER_PAGE),
    gsroffset: String((page - 1) * PER_PAGE),
    // the pictures the community has chosen as good
    gsrsearch: `${q || 'landscape'} filetype:bitmap filew:>${MIN_WIDTH - 1} incategory:"Quality images|Featured pictures on Wikimedia Commons"`,
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiextmetadatafilter: 'Artist|LicenseShortName',
    iiurlwidth: '500',
  })}`
}

// ---------- asking them ----------

type Get = (url: string) => Promise<Response>

/** Development and E2E: the answers and pictures in the fixtures. */
function fromFixtures(dir: string, url: string): Response {
  const { hostname, pathname } = new URL(url)
  const source = { 'wallhaven.cc': 'wallhaven', 'api.openverse.org': 'openverse', 'commons.wikimedia.org': 'commons' }[hostname]
  if (source && !pathname.endsWith('/thumb/')) return new Response(readFileSync(join(dir, `${source}.json`), 'utf8'))
  const pictures = readdirSync(dir).filter((f) => f.endsWith('.jpg'))
  const n = [...pathname].reduce((sum, c) => sum + c.charCodeAt(0), 0) % pictures.length
  return new Response(new Uint8Array(readFileSync(join(dir, pictures[n]!))))
}

const get: Get = async (url) => {
  const dir = config().fixturesDir && join(config().fixturesDir!, 'wallpapers')
  if (dir && existsSync(dir)) return fromFixtures(dir, url)
  let at = url
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(at, { redirect: 'manual', signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'Quadeck (https://github.com/firsttris/quadeck)' } })
    if (res.status < 300 || res.status >= 400) return res
    await res.body?.cancel()
    at = new URL(res.headers.get('location') ?? '', at).href
    if (!isPublic(at)) break
  }
  throw new Error('redirect')
}

const DAY = 24 * 3600 * 1000
/** Answers of the last day: Openverse allows ten searches a day without an account. */
const answers = new Map<string, { at: number; hits: Hits }>()
const known = new Map<string, Hit>()
/** Puts it at the end and drops the oldest. */
function keep<V>(map: Map<string, V>, key: string, value: V, max: number) {
  map.delete(key)
  map.set(key, value)
  for (const old of map.keys()) {
    if (map.size <= max) break
    map.delete(old)
  }
}
const keyOf = (source: PictureSource, id: string) => `${source}:${id}`

/** Fetches from a source; its refusals and an unreachable one as a message for the user. */
async function ask(source: PictureSource, url: string, getter: Get, search = false): Promise<Response> {
  const name = PICTURE_SOURCE_NAMES[source]
  const res = await getter(url).catch(() => {
    throw new HttpError(502, msg(m.wallpaper_search_offline, { source: name }))
  })
  if (res.ok) return res
  await res.body?.cancel()
  if (res.status === 429) throw new HttpError(503, search && source === 'openverse' ? msg(m.wallpaper_search_limitDay) : msg(m.wallpaper_search_limit, { source: name }))
  throw new HttpError(502, msg(m.wallpaper_search_failed, { source: name, status: res.status }))
}

export async function searchPictures(source: PictureSource, words: string, page: number, getter: Get = get): Promise<PictureResults> {
  const q = words.trim().replace(/\s+/g, ' ').slice(0, 100)
  const key = `${source}:${page}:${q.toLowerCase()}`
  let hits = answers.get(key)
  if (!hits || Date.now() - hits.at > DAY) {
    const res = await ask(source, searchUrl(source, q, page), getter, true)
    let body: unknown
    try {
      body = JSON.parse(await readLimited(res.body, 4 * 1024 * 1024))
    } catch {
      throw new HttpError(502, msg(m.wallpaper_search_failed, { source: PICTURE_SOURCE_NAMES[source], status: res.status }))
    }
    // Commons sends its errors with status 200
    const refused = source === 'commons' && (body as { error?: { code?: unknown } } | null)?.error
    if (refused) throw new HttpError(502, msg(m.wallpaper_search_failed, { source: PICTURE_SOURCE_NAMES[source], status: str(refused.code) ?? res.status }))
    hits = { at: Date.now(), hits: source === 'wallhaven' ? parseWallhaven(body) : source === 'openverse' ? parseOpenverse(body, page) : parseCommons(body) }
    keep(answers, key, hits, 200)
  }
  for (const it of hits.hits.items) keep(known, keyOf(source, it.id), it, 5000)
  return { more: hits.hits.more, items: hits.hits.items.map(({ thumb: _t, full: _f, ...shown }) => shown) }
}

/** A picture that was found; after a restart of the server the search has to be done again. */
function find(source: PictureSource, id: string): Hit {
  const hit = known.get(keyOf(source, id))
  if (!hit) throw new HttpError(404, msg(m.wallpaper_search_gone))
  return hit
}

async function picture(source: PictureSource, url: string, max: number, getter: Get): Promise<{ data: Uint8Array<ArrayBuffer>; type: string }> {
  const res = await ask(source, url, getter)
  const data = await readBytes(res, max).catch((e) => {
    if (e instanceof HttpError) throw e
    throw new HttpError(502, msg(m.wallpaper_search_offline, { source: PICTURE_SOURCE_NAMES[source] }))
  })
  const type = pictureType(data)
  if (!type) throw new HttpError(502, msg(m.wallpaper_search_failed, { source: PICTURE_SOURCE_NAMES[source], status: res.status }))
  return { data: data as Uint8Array<ArrayBuffer>, type }
}

export async function previewResponse(source: PictureSource, id: string, getter: Get = get): Promise<Response> {
  const { data, type } = await picture(source, find(source, id).thumb, 2 * 1024 * 1024, getter)
  return new Response(data, { headers: { 'content-type': type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" } })
}

// ---------- the chosen one ----------

const CREDIT = 'wallpaper.credit'

/** Fetches the picture and makes it the user's own wallpaper, from then on it comes from this server. */
export async function choosePicture(source: PictureSource, id: string, getter: Get = get): Promise<PictureCredit> {
  const { full, title, author, license, page } = find(source, id)
  const { data } = await picture(source, full, WALLPAPER_MAX, getter)
  saveWallpaper(data)
  const credit: PictureCredit = { source, title, author, license, page }
  setSetting(CREDIT, credit)
  return credit
}

/** Where the own wallpaper is from; undefined: the user has sent it. */
export const wallpaperCredit = () => getSetting<PictureCredit>(CREDIT)
export const forgetCredit = () => deleteSetting(CREDIT)
