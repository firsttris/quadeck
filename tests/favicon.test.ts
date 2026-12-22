import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

process.env.QUADECK_DATA_DIR = mkdtempSync(join(tmpdir(), 'quadeck-favicon-'))
const { faviconFor, faviconHeaders, faviconKnown } = await import('~/server/favicon')

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>'
const ICO = new Uint8Array([0, 0, 1, 0, 1, 0])
const html = (head: string) => new Response(`<!doctype html><html><head>${head}</head><body><div id="root"></div></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } })
const spa = () => html('<title>App</title>')

/** A test server: one handler per site (the first path segment), each request logged. */
function site(routes: Record<string, () => Response>) {
  const log: string[] = []
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(req) {
      const path = new URL(req.url).pathname
      log.push(path)
      const route = routes[path]
      if (route) return route()
      // a SPA answers every path with its page
      return path.startsWith('/spa/') ? spa() : new Response('not found', { status: 404 })
    },
  })
  return { url: `http://127.0.0.1:${server.port}`, log, stop: () => server.stop(true) }
}

const text = (d: Uint8Array) => new TextDecoder().decode(d)
const stops: (() => void)[] = []
afterAll(() => {
  for (const s of stops) s()
})
let n = 0
const key = () => `ct:test-${++n}`

describe('favicon of a service', () => {
  it('finds the icon its start page links to, also when /favicon.ico is the page itself', async () => {
    const s = site({
      '/': () => html('<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/app.css">'),
      '/favicon.svg': () => new Response(SVG, { headers: { 'content-type': 'image/svg+xml' } }),
      '/favicon.ico': spa,
    })
    stops.push(s.stop)
    const f = await faviconFor(key(), `${s.url}/`)
    expect(f?.type).toBe('image/svg+xml')
    expect(text(f!.data)).toBe(SVG)
  })

  it('reads "shortcut icon" and apple-touch-icon in any attribute order, relative to the service URL', async () => {
    const s = site({
      '/app/': () => html(`<link href='icons/fav.png?v=1&amp;x=2' REL='Shortcut Icon'>`),
      '/app/icons/fav.png': () => new Response(ICO, { headers: { 'content-type': 'image/png' } }),
      '/touch/': () => html('<link sizes="180x180" rel="apple-touch-icon" href="/touch.png">'),
      '/touch.png': () => new Response(ICO, { headers: { 'content-type': 'image/png' } }),
    })
    stops.push(s.stop)
    expect((await faviconFor(key(), `${s.url}/app/`))?.type).toBe('image/png')
    expect(s.log).toContain('/app/icons/fav.png')
    expect((await faviconFor(key(), `${s.url}/touch/`))?.type).toBe('image/png')
  })

  it('resolves a relative icon against the <base href> of the start page, like the browser does', async () => {
    const s = site({
      '/admin': () => html('<base href="/admin/"><link rel="icon" type="image/png" href="favicon.png">'),
      '/admin/favicon.png': () => new Response(ICO, { headers: { 'content-type': 'image/png' } }),
    })
    stops.push(s.stop)
    expect((await faviconFor(key(), `${s.url}/admin`))?.type).toBe('image/png')
    expect(s.log).toContain('/admin/favicon.png')
  })

  it('falls back to /favicon.svg and then /favicon.ico', async () => {
    const s = site({
      '/': spa,
      '/favicon.svg': () => new Response(SVG, { headers: { 'content-type': 'image/svg+xml; charset=utf-8' } }),
    })
    stops.push(s.stop)
    expect((await faviconFor(key(), `${s.url}/`))?.type).toBe('image/svg+xml')
    const t = site({ '/': spa, '/favicon.ico': () => new Response(ICO, { headers: { 'content-type': 'image/x-icon' } }) })
    stops.push(t.stop)
    expect((await faviconFor(key(), `${t.url}/`))?.type).toBe('image/x-icon')
  })

  it('never fetches an icon from another origin than the service', async () => {
    const other = site({ '/evil.png': () => new Response(ICO, { headers: { 'content-type': 'image/png' } }) })
    stops.push(other.stop)
    const s = site({ '/': () => html(`<link rel="icon" href="${other.url}/evil.png"><link rel="icon" href="//127.0.0.1:${new URL(other.url).port}/evil.png">`) })
    stops.push(s.stop)
    expect(await faviconFor(key(), `${s.url}/`)).toBeUndefined()
    expect(other.log).toEqual([])
    // nor through a <base> on another origin
    const b = site({ '/': () => html(`<base href="${other.url}/"><link rel="icon" href="evil.png">`) })
    stops.push(b.stop)
    expect(await faviconFor(key(), `${b.url}/`)).toBeUndefined()
    expect(other.log).toEqual([])
  })

  it('trusts the Content-Type, not the file name, and follows no redirects', async () => {
    const other = site({ '/favicon.ico': () => new Response(ICO, { headers: { 'content-type': 'image/x-icon' } }) })
    stops.push(other.stop)
    const s = site({
      '/': () => new Response(null, { status: 302, headers: { location: `${other.url}/` } }),
      '/favicon.svg': () => new Response('<html><script>alert(1)</script></html>', { headers: { 'content-type': 'text/html' } }),
      '/favicon.ico': () => new Response(null, { status: 302, headers: { location: `${other.url}/favicon.ico` } }),
    })
    stops.push(s.stop)
    expect(await faviconFor(key(), `${s.url}/`)).toBeUndefined()
    expect(other.log).toEqual([])
  })

  it('remembers what it found and what failed; tries once even when asked twice at the same time', async () => {
    const s = site({ '/': () => html('<link rel="icon" href="/i.svg">'), '/i.svg': () => new Response(SVG, { headers: { 'content-type': 'image/svg+xml' } }) })
    stops.push(s.stop)
    const k = key()
    expect(faviconKnown(k, `${s.url}/`)).toBeUndefined()
    const [a, b] = await Promise.all([faviconFor(k, `${s.url}/`), faviconFor(k, `${s.url}/`)])
    expect(a?.type).toBe('image/svg+xml')
    expect(b?.type).toBe('image/svg+xml')
    expect(s.log.filter((p) => p === '/i.svg')).toHaveLength(1)
    expect(faviconKnown(k, `${s.url}/`)).toBe(true)

    const none = site({})
    stops.push(none.stop)
    const k2 = key()
    expect(await faviconFor(k2, `${none.url}/`)).toBeUndefined()
    expect(faviconKnown(k2, `${none.url}/`)).toBe(false)
    const asked = none.log.length
    expect(await faviconFor(k2, `${none.url}/`)).toBeUndefined()
    expect(none.log).toHaveLength(asked) // not asked again until the miss expires
  })

  it('is served so that an SVG can never run as a page', () => {
    const h = faviconHeaders('image/svg+xml')
    expect(h['content-type']).toBe('image/svg+xml')
    expect(h['x-content-type-options']).toBe('nosniff')
    expect(h['content-security-policy']).toMatch(/default-src 'none'/)
    expect(h['content-security-policy']).toMatch(/sandbox/)
    expect(h['content-security-policy']).not.toMatch(/script/)
  })
})
