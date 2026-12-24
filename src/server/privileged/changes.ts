// The log of changes: every action behind the unlock gate, with the account that unlocked, the time
// and how it ended. Written where the actions run, so with the helper it belongs to root and the web
// app can only read it.

import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { BootEntryChange } from '~/shared/boot'
import type { CaddyChange } from '~/shared/caddy'
import type { ChangeEntry } from '~/shared/changes'
import type { FstabChange } from '~/shared/fstab'
import type { JobSpec } from '~/shared/packages'
import type { ShareChange } from '~/shared/shares'
import type { SshChange } from '~/shared/ssh'
import type { UserChange } from '~/shared/users'
import { writeFileAtomic } from '../atomic'
import { config } from '../config'
import type { Gate } from './gate'

/** A change is logged as "action[.variant]" (see actionLabel in src/shared/changes.ts) and what it was done to. */
type Describe<A extends unknown[]> = (...args: A) => { variant?: string; target?: string }

// biome-ignore lint/suspicious/noExplicitAny: each entry names the arguments of its own method (without the token)
const table = <T extends Record<string, Describe<any>>>(t: T) => t

const first: Describe<[string?]> = (target) => ({ target })
const none: Describe<[]> = () => ({})
const second: Describe<[string, string]> = (_a, target) => ({ target })

function job(spec: JobSpec) {
  const { kind } = spec
  const target =
    'names' in spec
      ? spec.names.join(' ')
      : 'unit' in spec
        ? spec.unit
        : 'paths' in spec
          ? [spec.paths.join(', '), 'toDir' in spec ? spec.toDir : 'target' in spec ? spec.target : undefined].filter(Boolean).join(' → ')
          : 'archive' in spec
            ? `${spec.archive} → ${spec.toDir}`
            : 'version' in spec
              ? spec.version
              : 'feature' in spec
                ? spec.feature
                : 'flavor' in spec
                  ? spec.flavor
                  : 'targets' in spec
                    ? spec.targets.join(', ')
                    : undefined
  return { variant: kind, target }
}

/** Only names go in: never the content of a file, a password or a key. */
export const LOGGED = table({
  unit: (action: string, name: string) => ({ variant: action, target: name }),
  daemonReload: none,
  podmanContainer: (id: string, action: string) => ({ variant: action, target: id.slice(0, 12) }),
  terminalOpen: (t: { kind: string; name?: string }) => ({ target: t.name }),
  createSecret: first,
  removeSecret: first,
  moveSecret: (file: string, _key: string, name: string) => ({ target: `${file}: ${name}` }),
  cleanPodman: (items: { id: string }[]) => ({ target: String(items.length) }),
  setPodmanPrune: (every: string | null) => ({ target: every ?? 'off' }),
  applyConfigFile: first,
  startJob: job,
  writeQuadlet: first,
  deleteQuadlet: first,
  setQuadletBoot: (name: string, on: boolean) => ({ variant: on ? 'on' : 'off', target: name }),
  setAutoUpdateTimer: (on: boolean) => ({ variant: on ? 'on' : 'off' }),
  setAutoUpdateDefault: (on: boolean) => ({ variant: on ? 'on' : 'off' }),
  writePodmanConfig: first,
  applyShare: (c: ShareChange) => ({ variant: c.spec ? 'save' : 'delete', target: c.kind === 'smb' ? (c.spec?.name ?? c.original) : (c.spec?.path ?? c.original?.path) }),
  shareService: (kind: string, action: string) => ({ target: `${kind} ${action}` }),
  applySsh: (c: SshChange) => ({ variant: c.kind, target: 'user' in c ? c.user : undefined }),
  sshService: first,
  smartSelfTest: first,
  makeDir: first,
  makeFile: first,
  writeTextFile: first,
  renamePath: (path: string, name: string) => ({ target: `${path} → ${name}` }),
  saveTimer: (spec: { name: string }) => ({ target: spec.name }),
  deleteTimer: first,
  setTimerSchedule: (name: string, calendar: string) => ({ target: `${name}: ${calendar}` }),
  timerAction: (name: string, action: string) => ({ target: `${name}: ${action}` }),
  writeUnitFile: second,
  deleteUnitFile: second,
  createUnit: first,
  setUnitEnabled: (name: string, on: boolean) => ({ variant: on ? 'on' : 'off', target: name }),
  applyFstab: (c: FstabChange) => ({ variant: c.kind, target: 'entry' in c ? c.entry.file : 'original' in c ? c.original.trim().split(/\s+/)[1] : undefined }),
  mountAction: (target: string, action: string) => ({ variant: action, target }),
  setBootDefault: first,
  setBootTimeout: first,
  cancelOneshot: none,
  updateBootLoader: none,
  createKernelEntry: first,
  removeBootEntry: first,
  writeBootEntry: (c: BootEntryChange) => ({ target: 'id' in c ? c.id : c.name }),
  reboot: (o: { entry?: string; firmware?: boolean }) => ({ target: o.firmware ? 'firmware' : o.entry }),
  applyUser: (c: UserChange) => ({ variant: c.kind, target: c.name }),
  applyCaddy: (c: CaddyChange) => ({ variant: c.kind === 'delete' ? 'delete' : 'save', target: 'addresses' in c ? c.addresses.join(' ') : 'address' in c ? c.address : 'Caddyfile' }),
  setCaddyPath: (path: string | null) => ({ target: path ?? undefined }),
  setDiskPower: first,
  saveBackupPlan: none,
  disableBackup: none,
  backupPassword: none,
  startBackup: first,
  backupDump: second,
  setupTarget: none,
  removeTarget: none,
  addBackupClient: first,
  updateBackupClient: first,
  renewBackupClient: first,
  removeBackupClient: first,
  setBackupClientPlan: first,
  backupClientAction: (name: string, action: string) => ({ target: `${name}: ${action}` }),
  backupClientLink: first,
})

/** Behind the gate, but only looking. */
export const NOT_LOGGED = ['check', 'diskSpace', 'diskSpaceScan']

const MAX_BYTES = 2_000_000

export class ChangeLog {
  constructor(readonly file = defaultFile()) {}

  add(e: ChangeEntry) {
    try {
      mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
      const fresh = !existsSync(this.file)
      appendFileSync(this.file, `${JSON.stringify(e)}\n`, { mode: 0o600 })
      if (fresh) chmodSync(this.file, 0o600)
      this.trim()
    } catch (err) {
      // a full disk must not stop the action it reports
      console.error('[quadeck] log of changes:', (err as Error).message)
    }
  }

  /** The newer half stays when the file has grown too large. */
  private trim() {
    if (statSync(this.file).size < MAX_BYTES) return
    const lines = readFileSync(this.file, 'utf8').trimEnd().split('\n')
    writeFileAtomic(this.file, `${lines.slice(lines.length >> 1).join('\n')}\n`, { mode: 0o600 })
  }

  /** The newest first. */
  list(limit = 500): ChangeEntry[] {
    if (!existsSync(this.file)) return []
    return readFileSync(this.file, 'utf8')
      .trimEnd()
      .split('\n')
      .slice(-limit)
      .reverse()
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as ChangeEntry]
        } catch {
          return [] // a line cut off by a power loss
        }
      })
  }
}

function defaultFile() {
  if (process.env.QUADECK_CHANGES) return process.env.QUADECK_CHANGES
  if (config().fixturesDir) return join(config().dataDir, 'changes.jsonl')
  return join(process.env.STATE_DIRECTORY?.split(':')[0] || '/var/lib/quadeck-helper', 'changes.jsonl')
}

/** The same object, with every method in LOGGED (and unlocking) written to the log once it has ended. */
export function logged<T extends { gate: Gate; changeLog: ChangeLog }>(target: T): T {
  const log = target.changeLog
  const methods = LOGGED as Record<string, Describe<unknown[]>>
  return new Proxy(target, {
    get(obj, prop) {
      const v = Reflect.get(obj, prop, obj) as unknown
      if (typeof v !== 'function' || typeof prop !== 'string') return v
      const run = (args: unknown[]) => (v as (...a: unknown[]) => Promise<unknown>).apply(obj, args)
      const describer = Object.hasOwn(methods, prop) ? methods[prop] : undefined
      if (!describer && prop !== 'unlock') return (...args: unknown[]) => run(args)
      return async (...args: unknown[]) => {
        const token = prop === 'unlock' ? undefined : (args[0] as string | undefined)
        // before it runs: locking in the meantime must not lose the name
        const user = describer ? obj.gate.userOf(token) : String(args[0])
        const what = describer ? describer(...args.slice(1)) : {}
        const entry = { at: Date.now(), user: (user ?? '').slice(0, 64), action: what.variant ? `${prop}.${what.variant}` : prop, ...(what.target ? { target: what.target.slice(0, 300) } : {}) }
        try {
          const r = await run(args)
          if (obj.gate.mode !== 'none' || describer) log.add(entry)
          return r
        } catch (e) {
          // Still locked: nothing was tried, the app asks for the password now. Refused for too many
          // attempts: a flood of those would push the real entries out.
          if (describer ? user !== undefined : (e as { status?: number }).status !== 429) log.add({ ...entry, error: (e as Error).message.slice(0, 500) })
          throw e
        }
      }
    },
  })
}
