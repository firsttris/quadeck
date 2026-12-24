// The second half of a self-update: the systemd units follow the new version, Quadeck restarts,
// and when the new version does not answer, the previous binary and units come back.
//
// This runs from the *previous* binary (kept next to the new one): it is known to start.

import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HELPER_UNIT, WEB_UNIT } from '../unit-file'
import { type ExecResult, run } from './exec'

const DEFAULT_BIN = '/usr/local/bin/quadeck'
export const UNITS = { helper: 'quadeck-helper.service', web: 'quadeck.service' } as const
type UnitKind = keyof typeof UNITS

export const previousBinary = (target: string) => `${target}.previous`
const unitBackup = (path: string) => `${path}.previous`

/**
 * SHA-256 of the unit files earlier releases installed (with the default binary path). A unit file
 * that is none of these, nor this version's, was edited by hand and stays as it is. The file from
 * before the root helper is missing on purpose: moving to two services needs install.sh.
 */
const RELEASED = new Set([
  '27f2f433d0d7ec7dab47ded28818622a7a0ba5cb3df0be1d8786c9295922aa71',
  'f5e33aa325e549129e193ab83f0fe99a04439451ae3ff75f94fdc1dd01ea342e',
  '92a468c17fb027621e194d11edae9c3d669eac30c7375242b0f9f3884e739b59',
  '021ca7a855249ab8593b94df8e542ac8f2059e118fc8060da48109c9471c54d7',
  'e17b6dfb0470b6e82e8871cc950f6d0ad3c61b099b272fcc140f388a9db12e93',
  '810f36c32d221cb3edec664d98bf991e26622fe736b0cc00f624a89e283db9c0',
  '9533179c34a032a23745ca99bc90c456618cf1ffaba82b0806ba8b99c83fff6a',
])
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

/** Whether Quadeck wrote this unit file itself (any version, wherever the binary is). */
export function isOwnUnit(text: string, binary: string): boolean {
  const t = text.replaceAll(binary, DEFAULT_BIN)
  return t === HELPER_UNIT || t === WEB_UNIT || RELEASED.has(sha256(t))
}

export interface FinishIo {
  run(argv: string[], opts?: { timeoutMs?: number }): Promise<ExecResult>
  /** The version the web app answers with, undefined while it does not answer. */
  health(): Promise<{ version?: string } | undefined>
  sleep(ms: number): Promise<unknown>
  log(line: string): void
  unitDir: string
}

/** Where a web app with this environment (/proc/<pid>/environ) listens. */
export function addressIn(environ: string): string {
  const env = new Map(environ.split('\0').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]))
  const host = env.get('QUADECK_HOST') || '0.0.0.0'
  const h = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host.includes(':') ? `[${host}]` : host
  return `http://${h}:${env.get('QUADECK_PORT') || 8484}`
}

export const systemIo = (log: (s: string) => void, exec: FinishIo['run'] = run, proc = '/proc'): FinishIo => ({
  run: exec,
  // The address comes from the running service itself: this process sees neither the drop-ins of
  // the unit nor, from a shell, /etc/quadeck/quadeck.env.
  health: async () => {
    const pid = Number((await exec(['systemctl', 'show', '-p', 'MainPID', '--value', UNITS.web])).stdout)
    if (!pid) return undefined
    let address: string
    try {
      address = addressIn(readFileSync(join(proc, String(pid), 'environ'), 'utf8'))
    } catch {
      return undefined // just ended
    }
    const r = await fetch(`${address}/api/health`, { signal: AbortSignal.timeout(5000) }).catch(() => undefined)
    return r?.ok ? ((await r.json().catch(() => ({}))) as { version?: string }) : undefined
  },
  sleep: Bun.sleep,
  log,
  unitDir: '/etc/systemd/system',
})

/** Writes the unit files the new binary prints; returns those that changed. */
export async function refreshUnits(target: string, io: FinishIo): Promise<string[]> {
  const changed: string[] = []
  for (const kind of Object.keys(UNITS) as UnitKind[]) {
    const path = join(io.unitDir, UNITS[kind])
    if (!existsSync(path) || lstatSync(path).isSymbolicLink()) continue
    const current = readFileSync(path, 'utf8')
    const printed = await io.run([target, 'print-unit', kind])
    if (printed.code !== 0 || !printed.stdout.startsWith('[Unit]')) continue
    const wanted = printed.stdout.replaceAll(DEFAULT_BIN, target)
    if (wanted === current) continue
    if (!isOwnUnit(current, target)) {
      io.log(`${path} was changed by hand and stays as it is. For your own settings use "systemctl edit ${UNITS[kind]}"; install.sh writes the unit anew.`)
      continue
    }
    copyFileSync(path, unitBackup(path))
    writeFileSync(`${path}.tmp`, wanted, { mode: 0o644 })
    chmodSync(`${path}.tmp`, 0o644) // whatever the umask
    renameSync(`${path}.tmp`, path)
    changed.push(path)
    io.log(`Updated: ${path}`)
  }
  if (changed.length) await io.run(['systemctl', 'daemon-reload'])
  return changed
}

/** How long the new version gets to answer (a Raspberry Pi with a large database takes its time). */
export const START_WAIT_MS = 90_000
const POLL_MS = 2000
/** Without an answer to go by: this many polls in a row with the same running process. */
const STEADY_POLLS = 8

/** Restarts Quadeck; goes back to the previous version when `version` does not answer in time. False: went back. */
export async function finishUpdate(target: string, version: string, io: FinishIo): Promise<boolean> {
  const previous = previousBinary(target)
  const units: string[] = []
  // only units that run now: a stopped service is not started by an update
  for (const u of [UNITS.helper, UNITS.web]) if ((await io.run(['systemctl', 'is-active', '--quiet', u])).code === 0) units.push(u)
  const changed = await refreshUnits(target, io)
  if (!units.length) {
    io.log('Quadeck is not running as a service: nothing to restart.')
    return true
  }
  // If the version that runs now cannot be asked either (a firewall, an address of its own), silence
  // says nothing about the new one: then it counts that the service stays up.
  const web = units.includes(UNITS.web)
  const asks = web && !!(await io.health())
  const restart = () => io.run(['systemctl', 'restart', ...units], { timeoutMs: START_WAIT_MS })
  const answers = async (wanted: (v?: string) => boolean) => {
    let last = ''
    let steady = 0
    for (let waited = 0; waited <= START_WAIT_MS; waited += POLL_MS) {
      let up = true
      if (asks) {
        const h = await io.health()
        up = !!h && wanted(h.version)
      } else if (web) {
        const state = (await io.run(['systemctl', 'show', '-p', 'ActiveState,NRestarts,MainPID', UNITS.web])).stdout
        steady = /^ActiveState=active$/m.test(state) && state === last ? steady + 1 : 0
        last = state
        up = steady >= STEADY_POLLS
      }
      const helper = !units.includes(UNITS.helper) || (await io.run(['systemctl', 'is-active', '--quiet', UNITS.helper])).code === 0
      if (up && helper) return true
      await io.sleep(POLL_MS)
    }
    return false
  }
  await restart()
  if (await answers((v) => v === version)) {
    for (const p of changed) rmSync(unitBackup(p), { force: true })
    io.log(`Quadeck ${version} is running.`)
    return true
  }
  io.log(`Quadeck ${version} does not answer: going back to the previous version.`)
  for (const p of changed) renameSync(unitBackup(p), p)
  if (existsSync(previous)) {
    copyFileSync(previous, `${target}.tmp`)
    renameSync(`${target}.tmp`, target)
  }
  await io.run(['systemctl', 'daemon-reload'])
  await io.run(['systemctl', 'reset-failed', ...units])
  await restart()
  io.log((await answers(() => true)) ? 'The previous version is running again.' : 'The previous version does not answer either: see journalctl -u quadeck -u quadeck-helper.')
  return false
}
