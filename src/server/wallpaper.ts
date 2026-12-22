// The user's own picture behind the start page: one file in the data directory, sent by the browser
// already scaled down (lib/wallpaper.ts). Only pictures that cannot contain scripts (no SVG).

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import { HttpError } from './auth'
import { config } from './config'

export const WALLPAPER_MAX = 12 * 1024 * 1024

const file = () => join(config().dataDir, 'wallpaper')

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to))

/** What the bytes are, whatever the browser says about them. */
export function pictureType(b: Uint8Array): string | undefined {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && ascii(b, 1, 8) === 'PNG\r\n\x1a\n') return 'image/png'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'image/webp'
  return undefined
}

export function saveWallpaper(data: Uint8Array) {
  if (!pictureType(data)) throw new HttpError(400, msg(m.wallpaper_error_type))
  mkdirSync(config().dataDir, { recursive: true })
  // written beside it first: a full disk leaves the old picture as it was
  const next = `${file()}.new`
  try {
    writeFileSync(next, data, { mode: 0o600 })
    renameSync(next, file())
  } finally {
    rmSync(next, { force: true })
  }
}

export function removeWallpaper() {
  rmSync(file(), { force: true })
}

/** The picture for the browser, 304 when it has it already. */
export function wallpaperResponse(request: Request): Response {
  if (!existsSync(file())) return new Response('not found', { status: 404, headers: { 'cache-control': 'no-store' } })
  const { size, mtimeMs } = statSync(file())
  const etag = `"${createHash('sha1').update(`${size}-${mtimeMs}`).digest('hex').slice(0, 16)}"`
  const headers = { etag, 'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" }
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers })
  const data = new Uint8Array(readFileSync(file()))
  return new Response(data, { headers: { ...headers, 'content-type': pictureType(data) ?? 'application/octet-stream' } })
}
