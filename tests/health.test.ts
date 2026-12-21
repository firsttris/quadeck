import { createServer, type Server, type Socket } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { checkTarget, checkUrl } from '~/server/health'
import { localHostSet, mergeServices } from '~/server/registry'

// Raw TCP servers, so a test can do what real devices do: drop the connection on HEAD
// (Deye logger, Brother printer) or answer HEAD with 510 (CCU3).
type Handler = (method: string, path: string, socket: Socket) => void

const servers: Server[] = []
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))))
})

async function serve(handler: Handler): Promise<{ port: number; seen: string[] }> {
  const seen: string[] = []
  const server = createServer((socket) => {
    socket.on('error', () => {})
    let buf = ''
    socket.on('data', (d) => {
      buf += d.toString()
      if (!buf.includes('\r\n\r\n')) return
      const [method = '', path = ''] = buf.split(' ')
      buf = ''
      seen.push(`${method} ${path}`)
      handler(method, path, socket)
    })
  })
  servers.push(server)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const addr = server.address()
  return { port: typeof addr === 'object' && addr ? addr.port : 0, seen }
}

const reply = (socket: Socket, status: string, body = 'hello') => socket.end(`HTTP/1.1 ${status}\r\nContent-Type: text/html\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`)

describe('checkUrl', () => {
  it('retries with GET when the device drops the connection on HEAD', async () => {
    const { port, seen } = await serve((method, _path, socket) => (method === 'HEAD' ? socket.resetAndDestroy() : reply(socket, '200 OK')))
    const r = await checkUrl(`http://127.0.0.1:${port}/general/status.html`)
    expect(r.health).toBe('ok')
    expect(r.note).toMatch(/^HTTP 200 · \d+ ms$/)
    expect(seen).toEqual(['HEAD /general/status.html', 'GET /general/status.html'])
  })

  it('counts a 401 on the GET retry as reachable', async () => {
    const { port } = await serve((method, _path, socket) => (method === 'HEAD' ? socket.resetAndDestroy() : reply(socket, '401 Unauthorized')))
    const r = await checkUrl(`http://127.0.0.1:${port}/`)
    expect(r.health).toBe('ok')
    expect(r.note).toMatch(/^HTTP 401 /)
  })

  it('HEAD 510, GET 200 → ok', async () => {
    const { port, seen } = await serve((method, _path, socket) => reply(socket, method === 'HEAD' ? '510 Not Extended' : '200 OK'))
    const r = await checkUrl(`http://127.0.0.1:${port}/`)
    expect(r.health).toBe('ok')
    expect(r.note).toMatch(/^HTTP 200 /)
    expect(seen).toEqual(['HEAD /', 'GET /'])
  })

  it('stays red when GET fails as well', async () => {
    const { port } = await serve((_method, _path, socket) => reply(socket, '503 Service Unavailable'))
    const r = await checkUrl(`http://127.0.0.1:${port}/`)
    expect(r).toEqual({ health: 'bad', note: 'HTTP 503' })
  })

  it('does not send GET when HEAD answers', async () => {
    const { port, seen } = await serve((_method, _path, socket) => reply(socket, '200 OK'))
    expect((await checkUrl(`http://127.0.0.1:${port}/`)).health).toBe('ok')
    expect(seen).toEqual(['HEAD /'])
  })

  it('HEAD and the GET retry share one time budget', async () => {
    // HEAD is dropped after 300 ms, GET never answers: with a 600 ms budget the whole check
    // must end near 600 ms, not 300 ms + another full 600 ms.
    const { port, seen } = await serve((method, _path, socket) => {
      if (method === 'HEAD') setTimeout(() => socket.resetAndDestroy(), 300)
    })
    const started = performance.now()
    const r = await checkUrl(`http://127.0.0.1:${port}/`, 600)
    const took = performance.now() - started
    expect(r.health).toBe('bad')
    expect(seen).toEqual(['HEAD /', 'GET /'])
    expect(took).toBeLessThan(850)
  })
})

describe('manual links on a host Caddy serves', () => {
  it('fall back to the Caddy upstream with the path and query of the link', async () => {
    const { port, seen } = await serve((_method, path, socket) => reply(socket, path.startsWith('/addons/mui/') ? '200 OK' : '404 Not Found'))
    // .invalid never resolves (RFC 2606), like *.home on a server whose DNS does not know it.
    const groups = mergeServices({
      candidates: [{ host: 'ccu3.invalid', url: 'https://ccu3.invalid', upstreams: [`127.0.0.1:${port}`], provider: 'caddy' }],
      containers: [],
      manual: [{ id: 1, name: 'CCU3 MUI', url: 'https://ccu3.invalid/addons/mui/?tab=1', healthCheck: true }],
      overrides: [],
      httpHealth: new Map(),
      localHosts: localHostSet([]),
    })
    const link = groups.flatMap((g) => g.items).find((s) => s.key === 'manual:1')!
    expect(link.probe).toBe(`http://127.0.0.1:${port}/addons/mui/?tab=1`)

    const r = await checkTarget({ url: link.url, probe: link.probe })
    expect(r.health).toBe('ok')
    expect(seen).toContain('HEAD /addons/mui/?tab=1')
  })

  it('get no fallback when Caddy does not serve their host', () => {
    const groups = mergeServices({
      candidates: [{ host: 'ccu3.invalid', url: 'https://ccu3.invalid', upstreams: ['127.0.0.1:1'], provider: 'caddy' }],
      containers: [],
      manual: [{ id: 2, name: 'OpenDTU', url: 'https://opendtu.invalid/', healthCheck: true }],
      overrides: [],
      httpHealth: new Map(),
      localHosts: localHostSet([]),
    })
    expect(groups.flatMap((g) => g.items).find((s) => s.key === 'manual:2')!.probe).toBeUndefined()
  })
})

describe('checkUrl: when GET is (not) sent', () => {
  it('does not retry with GET when HEAD runs out of time', async () => {
    const { port, seen } = await serve(() => {})
    const r = await checkUrl(`http://127.0.0.1:${port}/`, 400)
    expect(r.health).toBe('bad')
    expect(seen).toEqual(['HEAD /'])
  })

  it.each(['301 Moved Permanently', '302 Found', '401 Unauthorized', '403 Forbidden', '404 Not Found'])('HEAD %s → no GET', async (status) => {
    const { port, seen } = await serve((_m, _p, socket) => reply(socket, status))
    expect((await checkUrl(`http://127.0.0.1:${port}/`)).health).toBe('ok')
    expect(seen).toEqual(['HEAD /'])
  })

  it('HEAD 405, GET streams forever → ends quickly with the GET status', async () => {
    const { port } = await serve((method, _p, socket) => {
      if (method === 'HEAD') return reply(socket, '405 Method Not Allowed')
      socket.write('HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=f\r\nTransfer-Encoding: chunked\r\n\r\n')
      const t = setInterval(() => socket.writable && socket.write('5\r\nframe\r\n'), 20)
      socket.on('close', () => clearInterval(t))
    })
    const started = performance.now()
    const r = await checkUrl(`http://127.0.0.1:${port}/stream`, 3000)
    expect(r.health).toBe('ok')
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('manual link probe target', () => {
  const probeFor = (candidates: { host: string; url: string; upstreams: string[] }[], url: string) =>
    mergeServices({
      candidates: candidates.map((c) => ({ ...c, provider: 'caddy' })),
      containers: [],
      manual: [{ id: 9, name: 'x', url, healthCheck: true }],
      overrides: [],
      httpHealth: new Map(),
      localHosts: localHostSet([]),
    })
      .flatMap((g) => g.items)
      .find((s) => s.key === 'manual:9')!.probe

  it('longest path prefix wins, /addonsx is not /addons', () => {
    const c = [
      { host: 'h.invalid', url: 'https://h.invalid', upstreams: ['10.0.0.1:80'] },
      { host: 'h.invalid', url: 'https://h.invalid/addons', upstreams: ['10.0.0.2:81'] },
    ]
    expect(probeFor(c, 'https://h.invalid/addons/mui/')).toBe('http://10.0.0.2:81/addons/mui/')
    expect(probeFor(c, 'https://h.invalid/addons')).toBe('http://10.0.0.2:81/addons')
    expect(probeFor(c, 'https://h.invalid/addonsx')).toBe('http://10.0.0.1/addonsx')
  })

  it('host is matched case-insensitively, fragment is dropped', () => {
    expect(probeFor([{ host: 'h.invalid', url: 'https://h.invalid', upstreams: ['10.0.0.1:8080'] }], 'https://H.Invalid/a?b=1#frag')).toBe('http://10.0.0.1:8080/a?b=1')
  })

  it('keeps the probe on the upstream host for a path starting with //', () => {
    const p = probeFor([{ host: 'h.invalid', url: 'https://h.invalid', upstreams: ['10.0.0.1:8080'] }], 'https://h.invalid//elsewhere.invalid/x')
    expect(new URL(p!).host).toBe('10.0.0.1:8080')
  })

  it('a link on another port of the host is not the Caddy site', () => {
    // Caddy serves https://nas.invalid (→ 10.0.0.1:8080); the link goes straight to port 5000 on that host.
    expect(probeFor([{ host: 'nas.invalid', url: 'https://nas.invalid', upstreams: ['10.0.0.1:8080'] }], 'http://nas.invalid:5000/')).toBeUndefined()
  })

  it('http and https on the default port are the same Caddy site', () => {
    expect(probeFor([{ host: 'h.invalid', url: 'https://h.invalid', upstreams: ['10.0.0.1:8080'] }], 'http://h.invalid/')).toBe('http://10.0.0.1:8080/')
  })
})
