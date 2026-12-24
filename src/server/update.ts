// Updating Quadeck itself: `quadeck update` on the shell, or the self-update job from the app.
// Downloads the release binary for this platform from GitHub Releases, verifies its SHA-256
// against SHA256SUMS, swaps it in atomically and restarts the systemd units.

import { chmodSync, copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { SelfUpdateReport } from '~/shared/packages'
import { config } from './config'
import { run } from './exec'
import { finishUpdate, previousBinary, systemIo, UNITS } from './update-finish'

export const REPO = 'firsttris/quadeck'

export function isMusl(): boolean {
  if (existsSync('/etc/alpine-release')) return true
  try {
    return readdirSync('/lib').some((f) => f.startsWith('ld-musl-'))
  } catch {
    return false
  }
}

/** Release binary for this machine. Bun builds only exist for x64 and arm64 (no 32-bit ARM, no riscv). */
export function assetName(arch: string = process.arch, musl = isMusl()): string {
  if (arch !== 'x64' && arch !== 'arm64') throw new Error(`No Quadeck build for this architecture (${arch}); supported: x64, arm64`)
  const a = arch
  if (musl) return `quadeck-linux-${a}-musl`
  return a === 'x64' ? 'quadeck-linux-x64-baseline' : 'quadeck-linux-arm64'
}

/** Compares "1.2.3" style versions (a leading "v" is ignored). */
export function newer(latest: string, current: string): boolean {
  const p = (v: string) =>
    v
      .replace(/^v/, '')
      .split(/[.-]/)
      .map((x) => Number(x) || 0)
  const a = p(latest)
  const b = p(current)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  }
  return false
}

/** Why the update can't run from the app here (undefined: it can). */
export type SelfUpdateBlock = 'dev' | 'package' | 'off'

/**
 * Only the binary install.sh puts in place is replaced: not bun in development, not one in the
 * directories a package manager owns (the package updates it), not when switched off.
 */
export function selfUpdateBlocked(execPath: string = process.execPath, env: Record<string, string | undefined> = process.env): SelfUpdateBlock | undefined {
  if (env.QUADECK_SELF_UPDATE === 'off') return 'off'
  if (/^bun(-debug)?$/.test(basename(execPath))) return 'dev'
  if (/^\/(usr\/)?s?bin\//.test(execPath)) return 'package'
  return undefined
}

/** The checksum SHA256SUMS lists for exactly this file ("<sum>  <name>" or "<sum> *<name>"). */
export function expectedSum(sums: string, name: string): string | undefined {
  for (const line of sums.split('\n')) {
    const m = /^([0-9a-f]+)\s+\*?(\S+)$/i.exec(line.trim())
    if (m && m[2] === name) return m[1]!.toLowerCase()
  }
  return undefined
}

export interface LatestRelease {
  version: string
  url: string
}

/** The newest release on GitHub. */
export async function latestRelease(): Promise<LatestRelease> {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`)
  const rel = (await res.json()) as { tag_name: string; html_url: string }
  return { version: rel.tag_name.replace(/^v/, ''), url: rel.html_url }
}

const RELEASE_TTL = 60 * 60_000
const MIN_REFRESH_MS = 30_000

/** Whether a newer Quadeck is out: GitHub is asked at most once an hour (on "check now" every 30 s). */
export class ReleaseChecker {
  private cache?: SelfUpdateReport
  private pending?: Promise<SelfUpdateReport>

  constructor(
    private current: string,
    private fetchLatest: () => Promise<LatestRelease> = latestRelease,
    private blocked: () => SelfUpdateBlock | undefined = () => selfUpdateBlocked(),
    private now: () => number = Date.now,
  ) {}

  async report(refresh: boolean): Promise<SelfUpdateReport> {
    const c = this.cache
    if (c && this.now() - c.checkedAt < (refresh ? MIN_REFRESH_MS : RELEASE_TTL)) return c
    this.pending ??= this.check().finally(() => {
      this.pending = undefined
    })
    return this.pending
  }

  /** The update went in (the demo, where Quadeck does not restart): this is the version now. */
  installed(version: string) {
    this.current = version
    if (this.cache) this.cache = { ...this.cache, current: version, available: !!this.cache.latest && newer(this.cache.latest, version) }
  }

  private async check(): Promise<SelfUpdateReport> {
    const report: SelfUpdateReport = { checkedAt: this.now(), current: this.current, available: false }
    const blocked = this.blocked()
    if (blocked) report.blocked = blocked
    try {
      const rel = await this.fetchLatest()
      report.latest = rel.version
      report.url = rel.url
      report.available = newer(rel.version, this.current)
    } catch (e) {
      report.error = (e as Error).message
    }
    this.cache = report
    return report
  }
}

let checker: ReleaseChecker | undefined

/** The demo's "newest release": the next minor version, so there is always one to install. */
export function demoRelease(current: string): LatestRelease {
  const [major = 0, minor = 0] = current.split('.').map(Number)
  return { version: `${major}.${minor + 1}.0`, url: `https://github.com/${REPO}/releases` }
}

/** The app's checker; the demo offers a made-up next version instead of asking GitHub. */
export function releaseChecker(): ReleaseChecker {
  if (checker) return checker
  const fixtures = config().fixturesDir
  checker = fixtures
    ? new ReleaseChecker(
        __APP_VERSION__,
        async () => demoRelease(__APP_VERSION__),
        () => undefined,
      )
    : new ReleaseChecker(__APP_VERSION__)
  return checker
}

/**
 * Downloads exactly this release for this machine, checks its SHA-256 against SHA256SUMS and that
 * it starts, then swaps it in place of the running binary (atomic on the same filesystem).
 */
export async function installRelease(version: string, log: (s: string) => void, target: string = process.execPath): Promise<void> {
  const name = assetName()
  const base = `https://github.com/${REPO}/releases/download/v${version}`
  log(`Downloading v${version} (${name}) …`)
  const get = async (file: string) => {
    const res = await fetch(`${base}/${file}`, { signal: AbortSignal.timeout(10 * 60_000) })
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`)
    return res
  }
  const data = new Uint8Array(await (await get(name)).arrayBuffer())
  const expected = expectedSum(await (await get('SHA256SUMS')).text(), name)
  const actual = new Bun.CryptoHasher('sha256').update(data).digest('hex')
  if (!expected || expected !== actual) throw new Error('Checksum mismatch – update aborted')
  log(`SHA-256 ${actual} ✓`)

  const tmp = join(dirname(target), `.quadeck-update-${process.pid}`)
  writeFileSync(tmp, data, { mode: 0o755 })
  chmodSync(tmp, 0o755)
  const check = await run([tmp, 'version'])
  if (check.code !== 0) {
    rmSync(tmp, { force: true })
    throw new Error(`New binary does not start: ${check.stderr}`)
  }
  // kept for the way back when the new version does not start (update-finish.ts)
  if (existsSync(target)) {
    copyFileSync(target, `${previousBinary(target)}.tmp`)
    renameSync(`${previousBinary(target)}.tmp`, previousBinary(target))
  }
  renameSync(tmp, target)
  log(`Installed: ${target} → ${check.stdout.trim()}`)
}

/** The Quadeck units of this installation (helper and web, or one unit running everything as root). */
async function quadeckUnits(): Promise<string[]> {
  const units: string[] = []
  for (const u of Object.values(UNITS)) if ((await run(['systemctl', 'cat', u])).code === 0) units.push(u)
  return units
}

/**
 * Finishes the update a few seconds from now, from a unit of its own: the job that asks for it ends
 * first and reports, and the restart does not stop itself when it stops the helper. The previous
 * binary does it (`quadeck finish-update`), so there is a way back when the new one does not start.
 */
export async function scheduleRestart(version: string, log: (s: string) => void, target: string = process.execPath, delaySec = 3): Promise<boolean> {
  const units = Bun.which('systemd-run') ? await quadeckUnits() : []
  if (!units.length) {
    log('Please restart Quadeck to run the new version.')
    return false
  }
  const r = await run([
    'systemd-run',
    `--unit=quadeck-restart-${Date.now().toString(36)}`,
    '--collect',
    '--quiet',
    `--on-active=${delaySec}`,
    '--property=EnvironmentFile=-/etc/quadeck/quadeck.env',
    '--',
    previousBinary(target),
    'finish-update',
    target,
    version,
  ])
  if (r.code !== 0) {
    log(`Please restart ${units.join(' and ')}: ${r.stderr.trim()}`)
    return false
  }
  log(`Quadeck restarts in ${delaySec} s (${units.join(', ')}). If ${version} does not start, the previous version comes back.`)
  return true
}

/** Whether this process belongs to one of Quadeck's services (its control group), so a restart ends it. */
export function insideQuadeck(cgroup = '/proc/self/cgroup'): boolean {
  try {
    return /\/quadeck(-helper)?\.service(\/|$)/m.test(readFileSync(cgroup, 'utf8'))
  } catch {
    return false
  }
}

export async function selfUpdate(current: string, force = false) {
  const rel = await latestRelease()
  if (!force && !newer(rel.version, current)) {
    console.log(`Quadeck ${current} is up to date.`)
    return
  }
  await installRelease(rel.version, console.log)
  if (!Bun.which('systemctl')) {
    console.log('Please restart Quadeck to run the new version.')
    return
  }
  // In Quadeck's own terminal this process ends with the helper: a unit of its own does the rest.
  if (insideQuadeck()) {
    await scheduleRestart(rel.version, console.log)
    return
  }
  if (!(await finishUpdate(process.execPath, rel.version, systemIo(console.log)))) process.exitCode = 1
  const helper = await run(['systemctl', 'cat', UNITS.helper])
  if (helper.code !== 0) console.log('Note: this installation still runs entirely as root. Run install.sh again for the separate root helper.')
}
