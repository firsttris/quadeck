// Process entry for the single binary: CLI commands plus the HTTP server
// (static client assets + the TanStack Start handler).

import { statSync } from 'node:fs'
import { ensureSetupToken, PEER_HEADER, resetPassword } from './server/auth'
import { quadletContents, SystemBackup } from './server/backup/backend'
import { backupCli, readInput, writeOutput } from './server/backup/cli'
import { SystemBoot } from './server/boot/backend'
import { CaddyManager, SystemCaddyHost } from './server/caddy/backend'
import { config } from './server/config'
import { db } from './server/db'
import { checkExpectations, doctorReport, formatReport } from './server/doctor'
import { SystemFiles } from './server/files/backend'
import { SpaceScanner, SystemSpaceHost, spaceDir } from './server/files/space'
import { FstabManager, SystemFstabHost } from './server/fstab/backend'
import { SystemHardware } from './server/hardware/collect'
import { installNoLang, installRequestLang, withRequestLang } from './server/lang'
import { SystemNetwork } from './server/network/collect'
import { cleanupSudoers } from './server/packages/aur'
import { runJobCommand } from './server/packages/job'
import { selfArgv } from './server/packages/jobs'
import { SystemMaintenance } from './server/packages/maintenance'
import { createGate } from './server/privileged'
import { logged } from './server/privileged/changes'
import { serveHelper } from './server/privileged/helper-server'
import { LocalPrivileged } from './server/privileged/local'
import { SystemPodmanAdmin } from './server/quadlets/backend'
import { SystemShares } from './server/shares/backend'
import { SystemSmart } from './server/smart/backend'
import { SystemPower } from './server/smart/power'
import { SystemSsh } from './server/ssh/backend'
import { SystemUnitEditor } from './server/systemd/editor'
import { SystemTimers } from './server/timers/backend'
import { tlsFiles } from './server/tls'
import { selfUpdate } from './server/update'
import { finishUpdate, systemIo } from './server/update-finish'
import { SystemUsers } from './server/users/backend'
import { setLangResolver } from './shared/i18n'
import { HELPER_UNIT, WEB_UNIT } from './unit-file'

export interface StartServer {
  fetch(request: Request): Response | Promise<Response>
}

export interface MainOptions {
  server: StartServer
  /** URL path (e.g. "/assets/index-abc.js") → file path (embedded or on disk). */
  assets: Map<string, string>
  version: string
}

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  // Inline scripts are TanStack's hydration/scroll-restoration bootstrap.
  'content-security-policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
}

const MIME: Record<string, string> = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  woff: 'font/woff',
  png: 'image/png',
  ico: 'image/x-icon',
  json: 'application/json',
  webmanifest: 'application/manifest+json',
  txt: 'text/plain; charset=utf-8',
}

/** Encodings of the precompressed copies (vite.config.ts), best first. */
const PRECOMPRESSED = [
  ['br', '.br'],
  ['gzip', '.gz'],
] as const

/** Content codings the client accepts (q=0 excluded). */
function acceptedEncodings(req: Request): Set<string> {
  const out = new Set<string>()
  for (const part of (req.headers.get('accept-encoding') ?? '').split(',')) {
    const [name, ...params] = part.trim().toLowerCase().split(';')
    const q = params.map((p) => /^\s*q=([\d.]+)\s*$/.exec(p)?.[1]).find((v) => v !== undefined)
    if (name && (q === undefined || Number(q) > 0)) out.add(name)
  }
  return out
}

/** A static asset, precompressed if the client takes it; plain otherwise. */
function staticAsset(req: Request, pathname: string, assets: Map<string, string>): Response {
  const ext = pathname.split('.').pop() ?? ''
  const headers: Record<string, string> = {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'cache-control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
  }
  let file = assets.get(pathname)!
  const variants = PRECOMPRESSED.filter(([, suffix]) => assets.has(pathname + suffix))
  if (variants.length) {
    headers.vary = 'accept-encoding'
    const accepted = acceptedEncodings(req)
    const hit = variants.find(([enc]) => accepted.has(enc))
    if (hit) {
      headers['content-encoding'] = hit[0]
      file = assets.get(pathname + hit[1])!
    }
  }
  // Security headers set here directly: rebuilt by withHeaders(), the file would lose its length.
  return new Response(Bun.file(file), { headers: { ...SECURITY_HEADERS, ...headers } })
}

/**
 * Server-rendered pages are gzipped when the client takes it. Only complete
 * HTML documents: event streams and other streamed or binary bodies pass as they are.
 */
async function compressHtml(req: Request, res: Response): Promise<Response> {
  const type = res.headers.get('content-type') ?? ''
  if (res.status !== 200 || !res.body || !type.startsWith('text/html') || res.headers.has('content-encoding') || req.method !== 'GET') return res
  const h = new Headers(res.headers)
  h.append('vary', 'accept-encoding')
  if (!acceptedEncodings(req).has('gzip')) return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
  const body = new Uint8Array(await res.arrayBuffer())
  if (body.length < 1024) return new Response(body, { status: res.status, statusText: res.statusText, headers: h })
  h.set('content-encoding', 'gzip')
  h.delete('content-length')
  return new Response(Bun.gzipSync(body), { status: res.status, statusText: res.statusText, headers: h })
}

function withHeaders(res: Response): Response {
  // Responses from fetch()/static files may have immutable headers.
  const h = new Headers(res.headers)
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!h.has(k)) h.set(k, v)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
}

/**
 * systemctl stop/restart and `quadeck update` end the service with SIGTERM: the hub first writes
 * what it still holds in memory (container usage of the current 5 minutes, otherwise a gap in
 * the charts after every restart). The hub lives in the server bundle and on globalThis; it is
 * not imported here so the binary does not carry a second copy.
 */
function stopOnSignal() {
  for (const sig of ['SIGTERM', 'SIGINT'] as const)
    process.once(sig, () => {
      try {
        ;(globalThis as { __quadeckHub?: { stop(): void } }).__quadeckHub?.stop()
      } catch (e) {
        console.error('[quadeck] on shutdown', e)
      }
      process.exit(0)
    })
}

/** The same app over HTTPS on a port of its own. A port in use or a broken certificate file never stops the HTTP side. */
async function serveHttps(options: Omit<Parameters<typeof Bun.serve>[0], 'port' | 'tls'>) {
  const { host, httpsPort, dataDir, tls } = config()
  try {
    const files = await tlsFiles(dataDir, tls)
    Bun.serve({ ...options, port: httpsPort, tls: { cert: files.cert, key: files.key } } as Parameters<typeof Bun.serve>[0])
    // for the hint on the HTTP side (server-fns.ts); the server bundle has its own copy of the modules
    ;(globalThis as { __quadeckHttps?: number }).__quadeckHttps = httpsPort
    console.log(`[quadeck] listening on https://${host}:${httpsPort} (certificate SHA-256 ${files.fingerprint})`)
  } catch (e) {
    console.warn(`[quadeck] no HTTPS on port ${httpsPort}: ${(e as Error).message}`)
  }
}

export function serve(opts: MainOptions) {
  const cfg = config()
  stopOnSignal()
  db() // open + migrate before the first request
  const token = ensureSetupToken()
  installRequestLang()
  const options = {
    hostname: cfg.host,
    idleTimeout: 255, // SSE streams send a ping every 15–20 s
    // largest body: the speed test's upload (drain() reads up to 64 MiB); JSON routes limit themselves
    maxRequestBodySize: 65 * 1024 * 1024,
    async fetch(req: Request, srv: { requestIP(r: Request): { address: string } | null }) {
      const url = new URL(req.url)
      // .br/.gz copies are served in place of their file (content-encoding), never as files of their own
      if ((req.method === 'GET' || req.method === 'HEAD') && opts.assets.has(url.pathname) && !PRECOMPRESSED.some(([, suffix]) => url.pathname.endsWith(suffix)))
        return staticAsset(req, url.pathname, opts.assets)
      const headers = new Headers(req.headers)
      headers.delete(PEER_HEADER)
      headers.set(PEER_HEADER, srv.requestIP(req)?.address ?? 'unknown')
      const forwarded = new Request(req, { headers })
      try {
        return withHeaders(await compressHtml(req, await withRequestLang(req, () => opts.server.fetch(forwarded))))
      } catch (e) {
        console.error('[quadeck]', e)
        return withHeaders(new Response('Internal error', { status: 500 }))
      }
    },
  }
  const server = Bun.serve({ ...options, port: cfg.port })
  if (cfg.httpsPort) void serveHttps(options)
  console.log(`[quadeck] ${opts.version} listening on http://${cfg.host}:${server.port} (data: ${cfg.dataDir}${cfg.readonly ? ', read-only' : ''})`)
  // The token itself is not logged: the journal is readable by more than root.
  // The demo has nothing to protect: its link may be read from the log.
  if (token && cfg.fixturesDir) console.log(`[quadeck] Demo data. Open http://localhost:${server.port}/setup?token=${token} and choose a password (it also unlocks changes)`)
  else if (token) console.log(`[quadeck] No password set yet. Setup link (as root): quadeck setup-token`)
  // Start the collectors right away instead of on the first page view.
  void opts.server.fetch(new Request(`http://127.0.0.1:${server.port}/api/health`, { headers: { [PEER_HEADER]: '127.0.0.1' } }))
  return server
}

const HELP = `quadeck – dashboard for Podman servers with Quadlets

  quadeck [serve]        start the server (default)
  quadeck setup-token    print the token for the first setup
  quadeck passwd         reset the password (set it up again via /setup)
  quadeck helper         start the root helper (as root, Unix socket)
  quadeck print-unit web|helper   print a systemd unit (for install.sh)
  quadeck backup …       the server backup and the clients, for a shell or an agent (quadeck backup help)
  quadeck doctor [--json]   show what Quadeck finds on this system (distribution, package manager, Podman …)
  quadeck update         download the latest version from GitHub and restart the service
  quadeck version        print the version

Environment: QUADECK_HOST (0.0.0.0), QUADECK_PORT (8484), QUADECK_HTTPS_PORT (8485), QUADECK_DATA_DIR (/var/lib/quadeck),
          QUADECK_READONLY, QUADECK_PODMAN_SOCKET, QUADECK_CADDY_ADMIN, QUADECK_CADDYFILE,
          QUADECK_UNLOCK, QUADECK_PACKAGE_MANAGER, QUADECK_AUR_USER, QUADECK_QUADLET_DIR`

/**
 * CLI commands that touch the database run as the owner of the data
 * directory (user "quadeck"), so root never creates files the web app
 * cannot open (database, WAL, setup token).
 */
function dropToDataOwner() {
  if (process.getuid?.() !== 0) return
  try {
    const st = statSync(config().dataDir)
    if (st.uid !== 0) {
      process.setgid?.(st.gid)
      process.setuid?.(st.uid)
    }
  } catch {
    // no data directory yet: stay root (first start creates it)
  }
}

export async function main(argv: string[], opts: MainOptions) {
  process.umask(0o077) // database, WAL files, tokens and icon cache: root only
  const cmd = argv[0] ?? 'serve'
  switch (cmd) {
    case 'serve':
      serve(opts)
      return
    case 'version':
    case '--version':
    case '-v':
      console.log(opts.version)
      return
    case 'setup-token': {
      dropToDataOwner()
      db()
      const t = ensureSetupToken()
      console.log(t ?? 'Password is already set (reset it with: quadeck passwd)')
      return
    }
    case 'passwd': {
      dropToDataOwner()
      db()
      resetPassword()
      const t = ensureSetupToken()
      console.log(`Password reset, all sessions ended.\nSet it up again: http://<host>:${config().port}/setup?token=${t}`)
      return
    }
    case 'print-unit':
      process.stdout.write(argv[1] === 'helper' ? HELPER_UNIT : WEB_UNIT)
      return
    case 'helper': {
      if (process.getuid?.() !== 0) {
        console.error('quadeck helper must run as root')
        process.exit(1)
      }
      // The helper writes system files (/etc/fstab, containers.conf, smb.conf, units …) that
      // other users and tools must read: 0644/0755 as asked, not cut down to 0600/0700.
      // Its own secrets (history, backup credentials, Caddy state) set 0600/0700 explicitly.
      process.umask(0o022)
      cleanupSudoers()
      installNoLang()
      const podman = new SystemPodmanAdmin()
      serveHelper(
        config().helperSocket,
        logged(
          new LocalPrivileged(
            createGate(true),
            config().podmanSocket,
            new SystemMaintenance(),
            podman,
            new SystemShares(),
            new SystemSsh(),
            new SystemSmart(),
            new SystemFiles(),
            new SystemTimers(),
            new SystemUnitEditor(),
            new SystemNetwork(),
            new FstabManager(new SystemFstabHost()),
            new SystemBoot(),
            new SystemUsers(),
            new SystemHardware(),
            new CaddyManager(new SystemCaddyHost()),
            new SystemBackup({ self: selfArgv(), quadlets: quadletContents(podman) }),
            new SystemPower(),
            new SpaceScanner(new SystemSpaceHost(), spaceDir()),
          ),
        ),
      )
      return
    }
    case 'backup': {
      // As root: run|check are started by quadeck-backup(-check).service; the rest is for a person
      // or an agent in a shell (backup/cli.ts).
      if (argv[1] === 'run' || argv[1] === 'check')
        installNoLang() // run records stay language-neutral
      else setLangResolver(() => 'en')
      if (argv[1] !== 'help' && argv[1] !== 'guide' && argv[1] !== 'skill' && argv[1] !== undefined && process.getuid?.() !== 0) {
        console.error('quadeck backup: needs root (sudo quadeck backup …)')
        process.exit(1)
      }
      const backup = new SystemBackup({ self: selfArgv(), quadlets: quadletContents(new SystemPodmanAdmin()) })
      const code = await backupCli(argv.slice(1), { backup, out: (t) => console.log(t), err: (t) => console.error(t), read: readInput, write: writeOutput })
      return process.exit(code)
    }
    case 'job':
      // Started by the helper only (systemd-run or child process), as root.
      installNoLang()
      return process.exit(await runJobCommand(argv[1]))
    case 'doctor': {
      // --json for scripts, --expect key=value (repeatable) for CI
      installNoLang()
      const r = await doctorReport()
      console.log(argv.includes('--json') ? JSON.stringify(r, null, 2) : formatReport(r))
      const failed = checkExpectations(
        r,
        argv.flatMap((a, i) => (a === '--expect' && argv[i + 1] ? [argv[i + 1]!] : a.startsWith('--expect=') ? [a.slice(9)] : [])),
      )
      for (const f of failed) console.error(`doctor: ${f}`)
      return process.exit(failed.length ? 1 : 0)
    }
    case 'update':
      await selfUpdate(opts.version, argv.includes('--force'))
      return
    case 'finish-update':
      // Started by the self-update job only (scheduleRestart), from the previous binary, as root.
      if (process.getuid?.() !== 0 || !argv[1] || !argv[2]) return process.exit(2)
      return process.exit((await finishUpdate(argv[1], argv[2], systemIo(console.log))) ? 0 : 1)
    case 'help':
    case '--help':
    case '-h':
      console.log(HELP)
      return
    default:
      console.error(`Unknown command: ${cmd}\n\n${HELP}`)
      process.exit(2)
  }
}
