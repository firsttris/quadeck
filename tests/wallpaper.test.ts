import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'quadeck-wallpaper-'))
process.env.QUADECK_DATA_DIR = dir
const { pictureType, removeWallpaper, saveWallpaper, wallpaperResponse } = await import('~/server/wallpaper')
const { readBytes } = await import('~/server/http')

const bytes = (...b: number[]) => new Uint8Array(b)
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3)
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9)
const WEBP = new TextEncoder().encode('RIFF1234WEBPVP8 ')
const get = (etag?: string) => wallpaperResponse(new Request('http://x/api/wallpaper', { headers: etag ? { 'if-none-match': etag } : {} }))

describe('own wallpaper', () => {
  it('knows pictures by their content', () => {
    expect([JPEG, PNG, WEBP].map(pictureType)).toEqual(['image/jpeg', 'image/png', 'image/webp'])
    for (const other of ['<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>', '<!doctype html>', '']) expect(pictureType(new TextEncoder().encode(other))).toBeUndefined()
  })

  it('is stored, replaced, sent once and removed', async () => {
    expect(get().status).toBe(404)
    saveWallpaper(JPEG)
    const first = get()
    expect(first.headers.get('content-type')).toBe('image/jpeg')
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(JPEG)
    const etag = first.headers.get('etag')!
    expect(get(etag).status).toBe(304)
    saveWallpaper(PNG)
    expect(get(etag).headers.get('content-type')).toBe('image/png')
    expect(readdirSync(dir)).toEqual(['wallpaper'])
    removeWallpaper()
    expect(get().status).toBe(404)
  })

  it('anything else is refused and leaves the picture alone', () => {
    saveWallpaper(JPEG)
    expect(() => saveWallpaper(new TextEncoder().encode('<svg/>'))).toThrow()
    expect(get().headers.get('content-type')).toBe('image/jpeg')
  })

  it('a body over the limit is not read to the end', async () => {
    const body = () => new Request('http://x/', { method: 'PUT', body: new Uint8Array(100) })
    expect((await readBytes(body(), 100)).length).toBe(100)
    await expect(readBytes(body(), 99)).rejects.toMatchObject({ status: 413 })
  })
})
