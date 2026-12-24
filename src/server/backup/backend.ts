// Server backups with restic. SystemBackup works on the host (root helper or a
// single root process, and `quadeck backup run|check` started by its timer);
// FixtureBackup keeps demo data in memory.
//
// Everything lives in one root-only directory (QUADECK_BACKUP_DIR, default
// /var/lib/quadeck-helper/backup): plan.json, the repository password, the
// credentials (env), the exclude file, the run records and a cache of the
// snapshot list. The schedule is a pair of systemd units in /etc/systemd/system.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { m } from '~/paraglide/messages'
import {
  absPathProblem,
  BACKUP_TIMER,
  BACKUP_UNIT,
  type BackupClient,
  type BackupPlan,
  type BackupRun,
  type BackupSizes,
  type BackupSnapshot,
  type BackupState,
  type BackupSuggestion,
  backupActive,
  backupArgs,
  backupRunFrom,
  backupUnits,
  CHECK_TIMER,
  CHECK_UNIT,
  CLIENT_NAME,
  type ClientAction,
  type ClientChangedBy,
  clientChangedBy,
  clientRepo,
  excludeFile,
  type FolderListing,
  forgetArgs,
  type LsEntry,
  parseLs,
  parseSnapshots,
  REPO_SECRETS,
  repoString,
  SNAPSHOT_ID,
  suggestBackup,
  type TargetConfig,
  type TargetState,
  targetQuadlet,
  VOLUME_PATH,
} from '~/shared/backup'
import { AGENT_TOKEN, type AgentKind, type AgentReply, type ClientInventory, clientSettings, parseClientReport, parseInventory, pollText, queueAction } from '~/shared/backup-agent'
import { type ClientLink, type ClientPlan, clientScript, defaultClientPlan, parseClientPlan } from '~/shared/backup-client'
import type { LocalCa } from '~/shared/caddy'
import { localize, msg } from '~/shared/i18n'
import { writeFileAtomic } from '../atomic'
import { HttpError } from '../auth'
import { type ExecResult, run } from '../exec'
import type { PodmanAdmin } from '../quadlets/backend'
import { dirsWithVolumes, systemDirFs, treeDirFs } from './dirs'

export interface BackupAdmin {
  backupState(refresh?: boolean): Promise<BackupState>
  backupSuggest(): Promise<BackupSuggestion>
  backupSizes(paths: string[], excludes: string[]): Promise<BackupSizes>
  /** Folder names for the setup's folder browser; `compare`: which of these paths are on the same disk. */
  backupDirs(path: string, compare: string[]): Promise<FolderListing>
  backupLs(snapshot: string, dir: string): Promise<LsEntry[]>
  targetState(refresh?: boolean): Promise<TargetState>
}

/** Writes and reads of backed-up content; the caller has checked the unlock. */
export interface BackupBackend extends BackupAdmin {
  saveBackupPlan(plan: BackupPlan, secrets: Record<string, string>): Promise<BackupState>
  disableBackup(): Promise<BackupState>
  backupPassword(): Promise<string>
  startBackup(kind: 'backup' | 'check'): Promise<void>
  backupDump(snapshot: string, path: string): Promise<Response>
  /** Stores the target and returns its Quadlet (written by the caller through the Quadlet backend). */
  saveTarget(config: TargetConfig): Promise<string>
  clearTarget(): Promise<void>
  addClient(name: string, warnDays: number | undefined): Promise<{ password: string }>
  updateClient(name: string, change: { warnDays?: number | null; disabled?: boolean }): Promise<TargetState>
  renewClient(name: string): Promise<{ password: string }>
  removeClient(name: string, deleteData: boolean): Promise<TargetState>
  /** `by`: the Backups page (default) or `quadeck backup client plan set`. */
  setClientPlan(name: string, plan: ClientPlan, by?: Exclude<ClientChangedBy, 'client'>): Promise<TargetState>
  /** Something for the client to do with its next poll (within about 10 minutes). */
  clientAction(name: string, action: ClientAction): Promise<TargetState>
  /** A setup link (30 minutes) for the client's install/update script. */
  /** `caFor`: Caddy's local CA when Caddy serves that URL with it (the command checks it, the script brings it along). */
  clientLink(name: string, quadeckUrl: string, caFor?: CaFor): Promise<ClientLink>
  /**
   * The script behind a link, with a fresh access password and agent token. The link stays good
   * (same access and token again) until it expires or the client it set up talks to Quadeck.
   */
  redeemClientLink(token: string): Promise<string | undefined>
  /** A request of the client's `quadeck-backup`, authorised by its token (see AgentKind). */
  clientAgent(name: string, token: string, kind: AgentKind, body: string): Promise<AgentReply>
  /** The folders the client last reported, for the folder browser. */
  clientInventory(name: string): Promise<ClientInventory | null>
}

const MAX_CLIENT_RUNS = 10
const sha256 = (s: string) => createHash('sha256').update(s).digest()

/** A client's plan as it may come from the client: everything but the retention, which stays Quadeck's. */
export function clientProposal(body: string, current: ClientPlan | undefined): ClientPlan {
  let raw: unknown
  try {
    raw = JSON.parse(body)
  } catch {
    throw new HttpError(400, 'the plan is not JSON')
  }
  // `quadeck-backup plan show` prints { name, version, plan, appendOnly }: its edited output is taken as is.
  const o = raw && typeof raw === 'object' && 'plan' in raw && raw.plan && typeof raw.plan === 'object' ? raw.plan : raw
  const keep = (current ?? defaultClientPlan()).keep
  const { plan, error } = parseClientPlan(o && typeof o === 'object' ? { ...o, keep } : o)
  if (!plan) throw new HttpError(400, error!)
  return plan
}

const LINK_MINUTES = 30
export const LINK_TOKEN = /^[A-Za-z0-9_-]{32}$/

/** What a setup link hands out: made on its first fetch, the same on every further fetch. */
export interface LinkCredentials {
  access: string
  agentToken: string
  /** bcrypt of the access password. */
  hash: Promise<string>
}

/** The CA a link's command checks and its script brings along; `restic`: the repository is served with it too. */
export interface LinkCa {
  ca: LocalCa
  restic: boolean
}
export type CaFor = (url: string) => Promise<LocalCa | undefined>

/** The local CA for a setup link to `quadeckUrl`, and whether restic needs it for `repo` (rest:https://…). */
export async function linkCa(caFor: CaFor | undefined, quadeckUrl: string, repo: string): Promise<LinkCa | undefined> {
  const ca = await caFor?.(quadeckUrl).catch(() => undefined)
  if (!ca) return undefined
  const repoUrl = repo.replace(/^rest:/, '')
  const forRepo = repoUrl.startsWith('https://') ? await caFor!(repoUrl).catch(() => undefined) : undefined
  return { ca, restic: forRepo?.sha256 === ca.sha256 }
}

const linkReply = (l: { token: string; expires: number }, ca: LinkCa | undefined): ClientLink => (ca ? { ...l, ca: { sha256: ca.ca.sha256, fingerprint: ca.ca.fingerprint } } : l)

/**
 * Setup links, in memory (a restart of the helper invalidates them). A link can be fetched again
 * – reviewed first, or the script run a second time after it stopped half-way – and hands out the
 * same access and agent token each time, so an earlier half-install keeps working. It ends when it
 * expires, when the client it set up first talks to Quadeck (`settle`), or with a new link.
 */
export class LinkStore {
  private links = new Map<string, { name: string; url: string; expires: number; ca?: LinkCa; creds?: LinkCredentials }>()
  create(name: string, url: string, now = Date.now(), ca?: LinkCa) {
    for (const [k, v] of this.links) if (v.expires < now || v.name === name) this.links.delete(k)
    const token = randomBytes(24).toString('base64url')
    const expires = now + LINK_MINUTES * 60_000
    this.links.set(token, { name, url, expires, ca })
    return { token, expires }
  }
  /** The link and its credentials (made now on the first fetch), or undefined when unknown or expired. */
  get(token: string, hash: (access: string) => Promise<string>, now = Date.now()) {
    if (!LINK_TOKEN.test(token)) return undefined
    const l = this.links.get(token)
    if (!l || l.expires < now) {
      this.links.delete(token)
      return undefined
    }
    // Set before anything is awaited: a second fetch at the same time gets the same.
    if (!l.creds) {
      const access = accessPassword()
      l.creds = { access, agentToken: randomBytes(24).toString('base64url'), hash: hash(access) }
    }
    return { name: l.name, url: l.url, ca: l.ca, creds: l.creds }
  }
  /** The client set up with this agent token has talked to Quadeck: its link is done. */
  settle(name: string, agentToken: string) {
    for (const [k, v] of this.links) if (v.name === name && v.creds?.agentToken === agentToken) this.links.delete(k)
  }
  /** The client's access changed or it is gone: no link hands out the old one any more. */
  drop(name: string) {
    for (const [k, v] of this.links) if (v.name === name) this.links.delete(k)
  }
}

interface StoredClient extends Omit<BackupClient, 'lastAt' | 'snapshots' | 'size' | 'agent'> {
  /** bcrypt, kept so a disabled client can be enabled again with the same access. */
  hash: string
  /** SHA-256 of the client's token for /api/backup/agent (hex). */
  agentHash?: string
}

interface TargetFile {
  config?: TargetConfig
  clients: StoredClient[]
  sizes?: Record<string, number>
}

/** A random access password (letters and digits, easy to paste). */
export function accessPassword(len = 28) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  const bytes = randomBytes(len)
  return Array.from(bytes, (b) => abc[b % abc.length]).join('')
}

/** Last backup of a client from its repository, without the password: snapshot files are written per backup. */
export function clientRepoStatus(repoDir: string): { lastAt?: number; snapshots: number } {
  let names: string[] = []
  try {
    names = readdirSync(join(repoDir, 'snapshots'))
  } catch {
    return { snapshots: 0 }
  }
  let lastAt: number | undefined
  for (const n of names) {
    try {
      const t = statSync(join(repoDir, 'snapshots', n)).mtimeMs
      if (lastAt === undefined || t > lastAt) lastAt = t
    } catch {
      // removed meanwhile (prune)
    }
  }
  return { lastAt, snapshots: names.length }
}

export interface RestoreSpec {
  snapshot: string
  paths: string[]
  /** Absent: back to where the files came from. */
  target?: string
  /** Units stopped during an in-place restore. */
  stop: string[]
}

type Exec = (argv: string[], opts?: { timeoutMs?: number; env?: Record<string, string> }) => Promise<ExecResult>

export interface SystemBackupOptions {
  dir?: string
  unitDir?: string
  /** How systemd starts this binary (`quadeck`), for the units. */
  self?: string[]
  exec?: Exec
  /** Quadlet files with content, for the suggestions. */
  quadlets?: () => Promise<{ name: string; content: string }[]>
  /** Output lines of a run (journal of the unit, or a job's live view). */
  log?: (line: string) => void
}

const MAX_RUNS = 100

function writePrivate(path: string, content: string) {
  writeFileAtomic(path, content, { mode: 0o600 })
}

function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** KEY=value lines; values never contain a newline (checked in parseSecrets). */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const l of text.split('\n')) {
    const i = l.indexOf('=')
    if (i > 0 && /^[A-Z0-9_]+$/.test(l.slice(0, i))) out[l.slice(0, i)] = l.slice(i + 1)
  }
  return out
}

/**
 * A client's request on its stored record (changed in place: applied, plan, actions, scan, runs):
 * the same for the helper and the demo. `keep` stores a scan.
 */
export function agentReply(c: BackupClient, kind: AgentKind, body: string, appendOnly: boolean, keep: (inventory: ClientInventory) => void): AgentReply {
  switch (kind) {
    case 'settings':
      c.version ??= 0
      c.applied = { version: c.version, at: Date.now() }
      return { text: clientSettings(c.plan, c.version, appendOnly) }
    case 'plan':
      return { json: { name: c.name, version: c.version ?? 0, plan: c.plan ?? null, appendOnly } }
    case 'poll': {
      const actions = c.actions ?? []
      delete c.actions
      return { text: pollText(c.version ?? 0, actions) }
    }
    case 'preview':
      return { text: clientSettings(clientProposal(body, c.plan), c.version ?? 0, appendOnly) }
    case 'propose': {
      const plan = clientProposal(body, c.plan)
      if (JSON.stringify(plan) !== JSON.stringify(c.plan)) {
        c.plan = plan
        c.version = (c.version ?? 0) + 1
        c.changed = { by: 'client', at: Date.now() }
      }
      return { json: { version: c.version ?? 0, plan } }
    }
    case 'inventory': {
      const { inventory, error } = parseInventory(body)
      if (!inventory) throw new HttpError(400, error!)
      keep(inventory)
      c.scannedAt = inventory.at
      return { json: inventory }
    }
    case 'report': {
      const { run, error } = parseClientReport(body)
      if (!run) throw new HttpError(400, error!)
      c.runs = [run, ...(c.runs ?? [])].slice(0, MAX_CLIENT_RUNS)
      return { json: { ok: true } }
    }
  }
}

const NO_REPO = /Is there a repository|does not exist|no such file or directory|unable to open config|NoSuchBucket|NoSuchKey|404/i

/** Quadeck's own data: desktop, settings, users of the app (web app) and the histories of files and changes (helper). */
const OWN_DATA = ['/var/lib/quadeck', '/var/lib/quadeck-helper']

export class SystemBackup implements BackupBackend {
  readonly dir: string
  private unitDir: string
  private self: string[]
  private exec: Exec
  private quadlets: () => Promise<{ name: string; content: string }[]>
  private log: (line: string) => void

  constructor(o: SystemBackupOptions = {}) {
    this.dir = o.dir ?? (process.env.QUADECK_BACKUP_DIR?.trim() || join(process.env.STATE_DIRECTORY?.split(':')[0] || '/var/lib/quadeck-helper', 'backup'))
    this.unitDir = o.unitDir ?? '/etc/systemd/system'
    this.self = o.self ?? ['/usr/local/bin/quadeck']
    this.exec = o.exec ?? run
    this.quadlets = o.quadlets ?? (async () => [])
    // The journal of the unit: in English, stored texts stay language-neutral.
    this.log = o.log ?? ((l) => console.log(localize(l, 'en')))
  }

  private file = (name: string) => join(this.dir, name)

  private ensureDir() {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    chmodSync(this.dir, 0o700)
  }

  plan(): BackupPlan | undefined {
    return readJson<BackupPlan | undefined>(this.file('plan.json'), undefined)
  }

  runs(): BackupRun[] {
    return readJson<BackupRun[]>(this.file('runs.json'), [])
  }

  private addRun(r: BackupRun) {
    this.ensureDir()
    writePrivate(this.file('runs.json'), JSON.stringify([r, ...this.runs()].slice(0, MAX_RUNS)))
  }

  private secrets(): Record<string, string> {
    try {
      return parseEnvFile(readFileSync(this.file('env'), 'utf8'))
    } catch {
      return {}
    }
  }

  /** Environment for restic: repository, password file, cache, credentials. */
  resticEnv(plan: BackupPlan, secrets = this.secrets()): Record<string, string> {
    const allowed = Object.fromEntries(REPO_SECRETS[plan.repo.kind].filter((k) => secrets[k]).map((k) => [k, secrets[k]!]))
    return { ...allowed, RESTIC_REPOSITORY: repoString(plan.repo), RESTIC_PASSWORD_FILE: this.file('password'), RESTIC_CACHE_DIR: this.file('cache'), RESTIC_PROGRESS_FPS: '0.1' }
  }

  /** secrets: credentials not saved yet (checking a new plan); otherwise the stored ones. */
  private restic(plan: BackupPlan, args: string[], timeoutMs = 60_000, secrets?: Record<string, string>) {
    return this.exec(['restic', ...args], { env: this.resticEnv(plan, secrets), timeoutMs })
  }

  private installed() {
    return !!Bun.which('restic')
  }

  private async systemctl(...args: string[]) {
    return this.exec(['systemctl', ...args], { timeoutMs: 120_000 })
  }

  // ---------- reads ----------

  async backupState(refresh = false): Promise<BackupState> {
    const plan = this.plan()
    const runs = this.runs()
    const installed = this.installed()
    const state: BackupState = { installed, secretsSet: plan ? REPO_SECRETS[plan.repo.kind].filter((k) => this.secrets()[k]) : [], runs: runs.slice(0, 30), snapshots: [] }
    if (installed) {
      const v = await this.exec(['restic', 'version'], { timeoutMs: 10_000 })
      state.version = /restic ([\d.]+)/.exec(v.stdout)?.[1]
    }
    if (!plan) return state
    state.plan = plan
    const cache = readJson<{ at: number; snapshots: BackupSnapshot[]; size?: number; error?: string } | undefined>(this.file('snapshots.json'), undefined)
    if (refresh && installed) await this.refreshSnapshots(plan)
    const fresh = refresh ? readJson<typeof cache>(this.file('snapshots.json'), undefined) : cache
    if (fresh) Object.assign(state, { snapshots: fresh.snapshots, snapshotsAt: fresh.at, repoSize: fresh.size, ...(fresh.error ? { repoError: fresh.error } : {}) })
    const show = await this.systemctl('show', BACKUP_UNIT, CHECK_UNIT, BACKUP_TIMER, CHECK_TIMER, '-p', 'Id,ActiveState,NextElapseUSecRealtime', '--timestamp=unix')
    for (const block of show.stdout.split('\n\n')) {
      const p = Object.fromEntries(block.split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
      const next = Number((p.NextElapseUSecRealtime ?? '').replace('@', '')) * 1000
      if (p.Id === BACKUP_UNIT && p.ActiveState === 'activating') state.running = 'backup'
      if (p.Id === CHECK_UNIT && p.ActiveState === 'activating') state.running ??= 'check'
      if (p.Id === BACKUP_TIMER && next > 0) state.next = next
      if (p.Id === CHECK_TIMER && next > 0) state.nextCheck = next
    }
    if (plan.repo.kind === 'local') {
      let p = plan.repo.location
      while (!existsSync(p) && p !== '/') p = dirname(p)
      try {
        const s = await statfs(p)
        state.target = { free: s.bavail * s.bsize, size: s.blocks * s.bsize }
      } catch {
        // not reachable
      }
    }
    return state
  }

  /** Snapshot list and repository size into the cache (also after every run). */
  async refreshSnapshots(plan: BackupPlan) {
    const r = await this.restic(plan, ['snapshots', '--json', '--no-lock'], 120_000)
    if (r.code !== 0) {
      const old = readJson<Record<string, unknown>>(this.file('snapshots.json'), {})
      writePrivate(this.file('snapshots.json'), JSON.stringify({ ...old, at: Date.now(), error: r.stderr.trim().split('\n').filter(Boolean).pop() ?? `restic ${r.code}` }))
      return
    }
    const snapshots = parseSnapshots(r.stdout, this.runs())
    const stats = await this.restic(plan, ['stats', '--json', '--no-lock', '--mode', 'raw-data'], 300_000)
    let size: number | undefined
    try {
      size = (JSON.parse(stats.stdout) as { total_size?: number }).total_size
    } catch {
      // older restic or no access: no size
    }
    writePrivate(this.file('snapshots.json'), JSON.stringify({ at: Date.now(), snapshots, size }))
  }

  async backupSuggest() {
    return suggestBackup(
      await this.quadlets(),
      OWN_DATA.filter((d) => existsSync(d)),
    )
  }

  /** `volume:<name>` → its directory on the host. */
  async resolvePath(p: string): Promise<string | undefined> {
    if (!VOLUME_PATH.test(p)) return p
    const r = await this.exec(['podman', 'volume', 'inspect', '--format', '{{.Mountpoint}}', '--', p.slice('volume:'.length)], { timeoutMs: 20_000 })
    const mp = r.stdout.trim()
    return r.code === 0 && mp.startsWith('/') ? mp : undefined
  }

  async backupSizes(paths: string[], excludes: string[]): Promise<BackupSizes> {
    const valid = (p: string) => VOLUME_PATH.test(p) || !absPathProblem(p)
    if (paths.length > 50 || excludes.length > 50 || ![...paths, ...excludes].every((p) => typeof p === 'string' && valid(p))) throw new HttpError(400, msg(m.backup_error_tooMany))
    const du = async (p: string) => {
      const real = await this.resolvePath(p)
      if (!real || !existsSync(real)) return undefined
      const r = await this.exec(['du', '-sb', '--', real], { timeoutMs: 180_000 })
      const n = Number(r.stdout.split(/\s/)[0])
      return r.stdout && Number.isFinite(n) ? n : undefined
    }
    return {
      paths: await Promise.all(paths.map(async (path) => ({ path, bytes: await du(path) }))),
      excludes: await Promise.all(excludes.map(async (path) => ({ path, bytes: await du(path) }))),
    }
  }

  async backupDirs(path: string, compare: string[]): Promise<FolderListing> {
    return dirsWithVolumes(systemDirFs, path, compare, (c) => this.resolvePath(c))
  }

  async backupLs(snapshot: string, dir: string): Promise<LsEntry[]> {
    const plan = this.requirePlan()
    if (!SNAPSHOT_ID.test(snapshot) || (dir !== '/' && absPathProblem(dir))) throw new HttpError(400, msg(m.backup_error_path, { path: dir }))
    const r = await this.restic(plan, ['ls', '--json', '--no-lock', snapshot, dir], 120_000)
    if (r.code !== 0) throw new HttpError(502, r.stderr.trim() || `restic ${r.code}`)
    return parseLs(r.stdout, dir).map((e) => {
      try {
        const st = lstatSync(e.path)
        if (e.type !== 'file') return { ...e, now: 'same' as const }
        const same = st.size === e.size && (e.mtime === undefined || Math.abs(st.mtimeMs - e.mtime) < 1000)
        return { ...e, now: same ? ('same' as const) : ('changed' as const) }
      } catch {
        return { ...e, now: 'missing' as const }
      }
    })
  }

  private requirePlan(): BackupPlan {
    const plan = this.plan()
    if (!plan) throw new HttpError(409, msg(m.backup_error_notConfigured))
    if (!this.installed()) throw new HttpError(409, msg(m.backup_error_notInstalled))
    return plan
  }

  // ---------- writes ----------

  async saveBackupPlan(plan: BackupPlan, secrets: Record<string, string>): Promise<BackupState> {
    if (!this.installed()) throw new HttpError(409, msg(m.backup_error_notInstalled))
    this.ensureDir()
    if (!existsSync(this.file('password'))) writePrivate(this.file('password'), `${randomBytes(32).toString('base64url')}\n`)
    const merged = { ...this.secrets(), ...secrets }
    const needed = REPO_SECRETS[plan.repo.kind]
    const missing = needed.filter((k) => !merged[k])
    if (missing.length) throw new HttpError(400, msg(m.backup_error_secretMissing, { keys: missing.join(', ') }))
    if (plan.repo.kind === 'local' && !existsSync(dirname(plan.repo.location))) throw new HttpError(422, msg(m.backup_error_parentMissing, { path: dirname(plan.repo.location) }))

    // The repository: open it, or create it where there is none yet – with the new credentials,
    // which are stored only once they work (a typo must not replace credentials that worked).
    const cfg = await this.restic(plan, ['cat', 'config', '--no-lock'], 120_000, merged)
    if (cfg.code !== 0) {
      if (!NO_REPO.test(cfg.stderr)) throw new HttpError(422, msg(m.backup_error_repoOpen, { message: cfg.stderr.trim() }))
      const init = await this.restic(plan, ['init'], 180_000, merged)
      if (init.code !== 0) throw new HttpError(422, msg(m.backup_error_repoInit, { message: init.stderr.trim() }))
      this.log(msg(m.backup_log_initialised, { repo: repoString(plan.repo) }))
    }
    writePrivate(
      this.file('env'),
      `${Object.entries(merged)
        .map(([k, v]) => `${k}=${v}`)
        .join('\n')}\n`,
    )

    writePrivate(this.file('plan.json'), JSON.stringify(plan, null, 2))
    writePrivate(this.file('excludes'), excludeFile(plan))
    // Without folders only the target is set up: no units and no timer until there is something to back up.
    const active = backupActive(plan)
    const units = active ? backupUnits(plan, this.self, this.dir) : { [BACKUP_UNIT]: null, [BACKUP_TIMER]: null, [CHECK_UNIT]: null, [CHECK_TIMER]: null }
    for (const [name, content] of Object.entries(units)) {
      const path = join(this.unitDir, name)
      if (content === null) {
        if (existsSync(path)) {
          await this.systemctl('disable', '--now', name)
          rmSync(path)
        }
      } else writeFileAtomic(path, content)
    }
    await this.systemctl('daemon-reload')
    if (!active) return this.backupState()
    const en = await this.systemctl('enable', '--now', BACKUP_TIMER)
    if (en.code !== 0) throw new HttpError(500, en.stderr.trim())
    if (plan.check !== 'never') await this.systemctl('enable', '--now', CHECK_TIMER)
    return this.backupState()
  }

  async disableBackup(): Promise<BackupState> {
    for (const name of [BACKUP_TIMER, CHECK_TIMER]) await this.systemctl('disable', '--now', name)
    for (const name of [BACKUP_UNIT, BACKUP_TIMER, CHECK_UNIT, CHECK_TIMER]) rmSync(join(this.unitDir, name), { force: true })
    await this.systemctl('daemon-reload')
    // Password, credentials and run records stay: the repository is still readable after switching on again.
    rmSync(this.file('plan.json'), { force: true })
    return this.backupState()
  }

  async backupPassword() {
    this.requirePlan()
    return readFileSync(this.file('password'), 'utf8').trim()
  }

  async startBackup(kind: 'backup' | 'check') {
    const plan = this.requirePlan()
    if (kind === 'backup' && !backupActive(plan)) throw new HttpError(409, msg(m.backup_error_noFolders))
    if (kind === 'check' && (plan.check === 'never' || !backupActive(plan))) {
      // No unit for it: a one-off run of the same command.
      const r = await this.exec(
        ['systemd-run', '--unit=quadeck-backup-check-once', '--collect', '--quiet', '--description=Quadeck: check the backup repository (restic)', '--', ...this.self, 'backup', 'check'],
        { timeoutMs: 30_000 },
      )
      if (r.code !== 0) throw new HttpError(500, r.stderr.trim())
      return
    }
    const r = await this.systemctl('start', '--no-block', kind === 'backup' ? BACKUP_UNIT : CHECK_UNIT)
    if (r.code !== 0) throw new HttpError(500, r.stderr.trim())
  }

  async backupDump(snapshot: string, path: string): Promise<Response> {
    const plan = this.requirePlan()
    if (!SNAPSHOT_ID.test(snapshot) || absPathProblem(path)) throw new HttpError(400, msg(m.backup_error_path, { path }))
    // A directory comes as a zip; ls tells which it is.
    const parent = dirname(path)
    const entry = (await this.backupLs(snapshot, parent)).find((e) => e.path === path)
    if (!entry) throw new HttpError(404, msg(m.backup_error_notInSnapshot, { path }))
    const zip = entry.type === 'dir'
    const proc = Bun.spawn(['restic', 'dump', '--no-lock', ...(zip ? ['--archive', 'zip'] : []), snapshot, path], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, LC_ALL: 'C', ...this.resticEnv(plan) },
    })
    const reader = proc.stdout.getReader()
    const first = await reader.read()
    if (first.done) {
      const code = await proc.exited
      if (code !== 0) throw new HttpError(502, (await new Response(proc.stderr).text()).trim() || `restic ${code}`)
    }
    const body = new ReadableStream<Uint8Array>({
      start(ctrl) {
        if (!first.done) ctrl.enqueue(first.value)
        else ctrl.close()
      },
      async pull(ctrl) {
        const next = await reader.read()
        if (next.done) ctrl.close()
        else ctrl.enqueue(next.value)
      },
      cancel() {
        proc.kill()
      },
    })
    const name = basename(path) + (zip ? '.zip' : '')
    return new Response(first.done ? null : body, {
      headers: {
        'content-type': zip ? 'application/zip' : 'application/octet-stream',
        'content-disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        'cache-control': 'private, no-cache',
        'x-content-type-options': 'nosniff',
      },
    })
  }

  // ---------- backup target for clients ----------

  private target(): TargetFile {
    const t = readJson<TargetFile>(this.file('target.json'), { clients: [] })
    // Stored before the command line was told apart from the page: `quadeck` is the page.
    for (const c of t.clients)
      if (c.changed) {
        const by = clientChangedBy(c.changed.by)
        if (by) c.changed.by = by
        else delete c.changed
      }
    return t
  }

  /** Only target.json: for what the client reports (the rest-server's .htpasswd stays as it is). */
  private saveTargetFile(t: TargetFile) {
    this.ensureDir()
    writePrivate(this.file('target.json'), JSON.stringify(t, null, 2))
  }

  private writeTarget(t: TargetFile) {
    this.ensureDir()
    writePrivate(this.file('target.json'), JSON.stringify(t, null, 2))
    // The rest-server reads its users from .htpasswd in the data folder (and notices changes).
    if (t.config && existsSync(t.config.dataDir)) {
      writePrivate(
        join(t.config.dataDir, '.htpasswd'),
        t.clients
          .filter((c) => !c.disabled)
          .map((c) => `${c.name}:${c.hash}`)
          .join('\n') + (t.clients.some((c) => !c.disabled) ? '\n' : ''),
      )
    }
  }

  private client(t: TargetFile, name: string): StoredClient {
    const c = t.clients.find((x) => x.name === name)
    if (!c) throw new HttpError(404, msg(m.backup_error_clientUnknown, { name }))
    return c
  }

  async targetState(refresh = false): Promise<TargetState> {
    const t = this.target()
    const config = t.config
    if (refresh && config) {
      const sizes: Record<string, number> = {}
      for (const c of t.clients) {
        const r = await this.exec(['du', '-sb', '--', join(config.dataDir, c.name)], { timeoutMs: 600_000 })
        const n = Number(r.stdout.split(/\s/)[0])
        if (r.code === 0 && Number.isFinite(n)) sizes[c.name] = n
      }
      t.sizes = sizes
      writePrivate(this.file('target.json'), JSON.stringify(t, null, 2))
    }
    const clients = t.clients.map(({ hash: _h, agentHash, ...c }) => ({
      ...c,
      ...(agentHash ? { agent: true } : {}),
      ...(config ? clientRepoStatus(join(config.dataDir, c.name)) : {}),
      ...(t.sizes?.[c.name] !== undefined ? { size: t.sizes[c.name] } : {}),
    }))
    let disk: TargetState['disk']
    if (config)
      try {
        const st = await statfs(existsSync(config.dataDir) ? config.dataDir : dirname(config.dataDir))
        disk = { free: st.bavail * st.bsize, size: st.blocks * st.bsize }
      } catch {
        // not there
      }
    return { ...(config ? { config } : {}), clients, ...(disk ? { disk } : {}) }
  }

  async saveTarget(config: TargetConfig): Promise<string> {
    if (!existsSync(dirname(config.dataDir))) throw new HttpError(422, msg(m.backup_error_parentMissing, { path: dirname(config.dataDir) }))
    const plan = this.plan()
    if (plan?.repo.kind === 'local' && (config.dataDir === plan.repo.location || config.dataDir.startsWith(`${plan.repo.location}/`))) throw new HttpError(422, msg(m.backup_error_targetInRepo))
    mkdirSync(config.dataDir, { recursive: true, mode: 0o700 })
    const t = this.target()
    this.writeTarget({ ...t, config })
    return targetQuadlet(config)
  }

  async clearTarget() {
    const t = this.target()
    // Clients and their repositories stay: setting the target up again brings them back.
    this.writeTarget({ ...t, config: undefined })
  }

  async addClient(name: string, warnDays: number | undefined) {
    if (!CLIENT_NAME.test(name)) throw new HttpError(400, msg(m.backup_error_clientName))
    const t = this.target()
    if (!t.config) throw new HttpError(409, msg(m.backup_error_noTarget))
    if (t.clients.some((c) => c.name === name)) throw new HttpError(409, msg(m.backup_error_clientExists, { name }))
    const password = accessPassword()
    t.clients.push({ name, created: Date.now(), ...(warnDays ? { warnDays } : {}), hash: await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 }) })
    this.writeTarget(t)
    return { password }
  }

  async updateClient(name: string, change: { warnDays?: number | null; disabled?: boolean }) {
    const t = this.target()
    const c = this.client(t, name)
    if (change.warnDays !== undefined) {
      if (change.warnDays === null) delete c.warnDays
      else c.warnDays = change.warnDays
    }
    if (change.disabled !== undefined) {
      if (change.disabled) c.disabled = true
      else delete c.disabled
    }
    this.writeTarget(t)
    return this.targetState()
  }

  async renewClient(name: string) {
    const t = this.target()
    const c = this.client(t, name)
    const password = accessPassword()
    c.hash = await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 })
    this.linkStore.drop(name)
    this.writeTarget(t)
    return { password }
  }

  async removeClient(name: string, deleteData: boolean) {
    const t = this.target()
    this.client(t, name)
    this.linkStore.drop(name)
    t.clients = t.clients.filter((c) => c.name !== name)
    if (t.sizes) delete t.sizes[name]
    this.writeTarget(t)
    if (deleteData && t.config && CLIENT_NAME.test(name)) rmSync(join(t.config.dataDir, name), { recursive: true, force: true })
    if (CLIENT_NAME.test(name)) rmSync(this.inventoryFile(name), { force: true })
    return this.targetState()
  }

  private linkStore = new LinkStore()

  async setClientPlan(name: string, plan: ClientPlan, by: Exclude<ClientChangedBy, 'client'> = 'ui') {
    const t = this.target()
    const c = this.client(t, name)
    c.plan = plan
    c.version = (c.version ?? 0) + 1
    c.changed = { by, at: Date.now() }
    this.writeTarget(t)
    return this.targetState()
  }

  async clientAction(name: string, action: ClientAction) {
    const t = this.target()
    const c = this.client(t, name)
    if (action === 'run' && !c.plan) throw new HttpError(409, msg(m.backup_error_clientNoPlan, { name }))
    c.actions = queueAction(c.actions, action)
    this.saveTargetFile(t)
    return this.targetState()
  }

  async clientLink(name: string, quadeckUrl: string, caFor?: CaFor) {
    const t = this.target()
    this.client(t, name)
    if (!t.config) throw new HttpError(409, msg(m.backup_error_noTarget))
    const ca = await linkCa(caFor, quadeckUrl, clientRepo(t.config, name))
    return linkReply(this.linkStore.create(name, quadeckUrl, Date.now(), ca), ca)
  }

  async redeemClientLink(token: string) {
    const link = this.linkStore.get(token, (access) => Bun.password.hash(access, { algorithm: 'bcrypt', cost: 10 }))
    if (!link) return undefined
    const hash = await link.creds.hash
    // Read after bcrypt: another request may have changed the file meanwhile.
    const t = this.target()
    const c = t.clients.find((x) => x.name === link.name)
    if (!c || !t.config) return undefined
    // The access and token the script carries are the only valid ones from now on.
    c.hash = hash
    c.agentHash = sha256(link.creds.agentToken).toString('hex')
    delete c.disabled
    c.version ??= 0
    this.writeTarget(t)
    return clientScript({
      agentToken: link.creds.agentToken,
      name: c.name,
      repo: clientRepo(t.config, c.name),
      user: c.name,
      access: link.creds.access,
      appendOnly: t.config.appendOnly,
      plan: c.plan,
      version: c.version,
      quadeckUrl: link.url,
      ca: link.ca?.ca.pem,
      resticCa: link.ca?.restic,
    })
  }

  private inventoryFile = (name: string) => join(this.dir, 'inventory', `${name}.json`)

  async clientInventory(name: string) {
    if (!CLIENT_NAME.test(name)) throw new HttpError(400, msg(m.backup_error_clientName))
    return readJson<ClientInventory | null>(this.inventoryFile(name), null)
  }

  /** The client behind a token; unknown name and wrong token look the same. */
  private agentClient(t: TargetFile, name: string, token: string): StoredClient {
    const c = t.clients.find((x) => x.name === name)
    const ok = !!c?.agentHash && AGENT_TOKEN.test(token) && timingSafeEqual(sha256(token), Buffer.from(c.agentHash, 'hex'))
    if (!c || !ok) throw new HttpError(401, 'unknown client or token – run the setup command from Quadeck again')
    if (c.disabled || !t.config) throw new HttpError(403, 'this client is disabled in Quadeck')
    return c
  }

  async clientAgent(name: string, token: string, kind: AgentKind, body: string): Promise<AgentReply> {
    const t = this.target()
    const c = this.agentClient(t, name, token)
    const appendOnly = t.config!.appendOnly
    // Any request with the token: the client is there, and its setup is done (the link ends).
    c.lastSeen = Date.now()
    this.linkStore.settle(name, token)
    const reply = agentReply(c, kind, body, appendOnly, (inventory) => {
      mkdirSync(join(this.dir, 'inventory'), { recursive: true, mode: 0o700 })
      writePrivate(this.inventoryFile(name), JSON.stringify(inventory))
    })
    this.saveTargetFile(t)
    return reply
  }

  // ---------- runs (`quadeck backup run|check`, restore jobs) ----------

  /** Stops units, runs `restic backup`, starts them again, applies the retention. Returns the run record. */
  async runBackup(): Promise<BackupRun> {
    const plan = this.plan()
    const startedAt = Date.now()
    const fail = (message: string): BackupRun => {
      const r: BackupRun = { kind: 'backup', startedAt, endedAt: Date.now(), status: 'failed', errors: [], message }
      this.addRun(r)
      this.log(message)
      return r
    }
    if (!plan) return fail(msg(m.backup_error_notConfigured))
    if (!this.installed()) return fail(msg(m.backup_error_notInstalled))
    if (!backupActive(plan)) {
      // Only the target so far: nothing to do, and no failed run to warn about.
      const message = msg(m.backup_error_noFolders)
      this.log(message)
      return { kind: 'backup', startedAt, endedAt: Date.now(), status: 'failed', errors: [], message }
    }
    const paths: string[] = []
    for (const p of plan.paths) {
      const real = await this.resolvePath(p)
      if (real && existsSync(real)) paths.push(real)
      else this.log(msg(m.backup_log_skipped, { path: p }))
    }
    if (!paths.length) return fail(msg(m.backup_error_noPathsFound))
    writePrivate(this.file('excludes'), excludeFile(plan))

    // Only what was running is started again afterwards.
    const stopped: string[] = []
    for (const unit of plan.stop) {
      const active = (await this.systemctl('is-active', unit)).stdout.trim()
      if (active !== 'active' && active !== 'activating') continue
      this.log(`systemctl stop ${unit}`)
      const s = await this.systemctl('stop', unit)
      if (s.code === 0) stopped.push(unit)
      else this.log(s.stderr.trim())
    }
    let result: ExecResult
    try {
      this.log(`restic backup ${paths.join(' ')}`)
      result = await this.restic(plan, ['backup', ...backupArgs(plan, this.file('excludes'), paths)], 24 * 3600_000)
    } finally {
      for (const unit of stopped) {
        this.log(`systemctl start ${unit}`)
        const s = await this.systemctl('start', unit)
        if (s.code !== 0) this.log(s.stderr.trim())
      }
    }
    const rec = backupRunFrom(result.code, result.stdout, result.stderr, startedAt, Date.now())
    for (const e of rec.errors) this.log(e)
    if (rec.status !== 'failed') {
      this.log(msg(m.backup_log_done, { files: rec.files ?? 0, snapshot: rec.snapshot?.slice(0, 8) ?? '' }))
      const f = await this.restic(plan, ['forget', ...forgetArgs(plan)], 6 * 3600_000)
      this.log(f.stdout.trim())
      if (f.code !== 0) {
        this.log(f.stderr.trim())
        rec.status = 'warning'
        rec.errors.push(msg(m.backup_log_forgetFailed, { message: f.stderr.trim().split('\n').pop() ?? '' }))
      }
    } else this.log(rec.message ?? '')
    rec.endedAt = Date.now()
    this.addRun(rec)
    await this.refreshSnapshots(plan)
    return rec
  }

  /** `restic check`, reading a part of the data monthly/weekly. */
  async runCheck(): Promise<BackupRun> {
    const plan = this.plan()
    const startedAt = Date.now()
    if (!plan || !this.installed()) {
      const r: BackupRun = { kind: 'check', startedAt, endedAt: Date.now(), status: 'failed', errors: [], message: msg(plan ? m.backup_error_notInstalled : m.backup_error_notConfigured) }
      this.addRun(r)
      return r
    }
    const r = await this.restic(plan, ['check', '--read-data-subset=5%'], 24 * 3600_000)
    this.log(r.stdout.trim())
    const rec: BackupRun = {
      kind: 'check',
      startedAt,
      endedAt: Date.now(),
      status: r.code === 0 ? 'ok' : 'failed',
      errors: [],
      ...(r.code !== 0 ? { message: r.stderr.trim().split('\n').filter(Boolean).pop() ?? `restic ${r.code}` } : {}),
    }
    if (r.code !== 0) this.log(r.stderr.trim())
    this.addRun(rec)
    return rec
  }

  /** Restores paths of a snapshot into a folder or in place; returns restic's exit code. */
  async restore(spec: RestoreSpec): Promise<number> {
    const plan = this.requirePlan()
    if (!SNAPSHOT_ID.test(spec.snapshot) || !spec.paths.length || spec.paths.some((p) => absPathProblem(p)) || (spec.target !== undefined && absPathProblem(spec.target)))
      throw new HttpError(400, msg(m.backup_error_path, { path: spec.target ?? '' }))
    const stopped: string[] = []
    if (spec.target === undefined)
      for (const unit of spec.stop) {
        const active = (await this.systemctl('is-active', unit)).stdout.trim()
        if (active !== 'active' && active !== 'activating') continue
        this.log(`systemctl stop ${unit}`)
        if ((await this.systemctl('stop', unit)).code === 0) stopped.push(unit)
      }
    try {
      if (spec.target) mkdirSync(spec.target, { recursive: true, mode: 0o750 })
      const args = ['restore', spec.snapshot, '--target', spec.target ?? '/', ...spec.paths.flatMap((p) => ['--include', p])]
      this.log(`restic ${args.join(' ')}`)
      const r = await this.restic(plan, args, 24 * 3600_000)
      for (const l of `${r.stdout}\n${r.stderr}`.split('\n').filter(Boolean)) this.log(l)
      return r.code
    } finally {
      for (const unit of stopped) {
        this.log(`systemctl start ${unit}`)
        await this.systemctl('start', unit)
      }
    }
  }
}

/** Every Quadlet file with its content, for the suggestions. */
export function quadletContents(admin: Pick<PodmanAdmin, 'quadlets' | 'readQuadlet'>) {
  return async () => Promise.all((await admin.quadlets()).map(async (f) => ({ name: f.name, content: await admin.readQuadlet(f.name).catch(() => '') })))
}

/** Is a path a directory? (for the restore target check in the web app) */
export function isDir(p: string) {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

// ---------- demo ----------

const DAY = 86_400_000

/** The demo's folders besides the Quadlet mounts: a backup disk, media, a home. */
const DEMO_DIRS = [
  '/mnt/backup',
  '/mnt/backup/old-borg',
  '/mnt/media/movies',
  '/mnt/media/tvshows',
  '/home/tristan/Downloads',
  '/home/tristan/.config',
  '/srv/backups',
  '/var/lib/containers/storage/volumes',
  '/opt',
]
/** The demo laptop's scan: a home with projects, caches and a Steam library. */
const DEMO_INVENTORY = (): ClientInventory => {
  const h = '/home/tristan'
  const d: [number, string][] = [
    [96e6, ''],
    [8.2e6, '/Dokumente'],
    [1.1e6, '/Dokumente/Steuer'],
    [3.4e6, '/Dokumente/Verträge'],
    [41e6, '/Bilder'],
    [38e6, '/Bilder/Urlaub'],
    [2.1e6, '/Musik'],
    [6.4e6, '/Downloads'],
    [14e6, '/Projekte'],
    [9.5e6, '/Projekte/quadeck'],
    [1.2e6, '/Projekte/quadeck/node_modules'],
    [3.9e6, '/Projekte/website'],
    [0.8e6, '/Projekte/website/node_modules'],
    [2.6e6, '/.cache'],
    [0.9e6, '/.config'],
    [31e6, '/.local'],
    [30.5e6, '/.local/share'],
    [30.2e6, '/.local/share/Steam'],
    [0.2e6, '/.local/share/Trash'],
    [0.01e6, '/.ssh'],
  ]
  const text = [
    `home\t${h}`,
    ...d.map(([kib, p]) => `d\t${kib}\t${h}${p}`),
    `m\t${h}/Projekte/quadeck/.git`,
    `m\t${h}/Projekte/website/.git`,
    `m\t${h}/Projekte/quadeck/node_modules`,
    `m\t${h}/Projekte/website/node_modules`,
  ].join('\n')
  return parseInventory(text, Date.now() - 5 * 3600_000).inventory!
}
const DEMO_MOUNTS = { '/': { size: 500e9, free: 210e9 }, '/mnt/backup': { size: 4e12, free: 2.6e12 }, '/mnt/media': { size: 8e12, free: 1.1e12 } }

export class FixtureBackup implements BackupBackend {
  private plan: BackupPlan | undefined
  private runs: BackupRun[] = []
  private snapshots: BackupSnapshot[] = []
  private secrets = new Set<string>()
  private running: 'backup' | 'check' | undefined
  private targetConfig: TargetConfig | undefined = { dataDir: '/srv/backups', port: 8000, appendOnly: false, url: 'http://nas-01.local:8000' }
  private clients: BackupClient[]

  constructor(
    private quadlets: () => Promise<{ name: string; content: string }[]> = async () => [],
    now = Date.now(),
  ) {
    const at = (daysAgo: number) => {
      const d = new Date(now - daysAgo * DAY)
      d.setHours(2, 0, 0, 0)
      return d.getTime()
    }
    this.plan = {
      repo: { kind: 'local', location: '/mnt/backup/restic' },
      paths: ['/srv/immich/upload', '/srv/jellyfin/config', 'volume:caddy-data', '/etc/caddy', '/etc'],
      exclude: { presets: ['caches', 'temp', 'nobackup'], dirs: ['/srv/immich/upload/thumbs', '/srv/immich/upload/encoded-video'], patterns: ['**/.DS_Store'] },
      stop: ['immich.service', 'immich-ml.service'],
      schedule: { every: 'daily', time: '02:00' },
      keep: { daily: 7, weekly: 4, monthly: 6 },
      check: 'monthly',
      passwordSaved: true,
    }
    const added = [1.8, 0.7, 0.4, 0.3, 1.1, 0.6, 6.4, 0.5, 0.3, 0.2, 1.1, 0.4, 0.7, 0.9]
    let total = 371e9
    this.runs = added.map((gb, i) => {
      const startedAt = at(i)
      const warn = i === 3
      const r: BackupRun = {
        kind: 'backup',
        startedAt,
        endedAt: startedAt + (300 + ((i * 37) % 120)) * 1000,
        status: warn ? 'warning' : 'ok',
        snapshot: (0x4f1c9a2e + i * 0x1111).toString(16).padStart(8, '0') + 'c0ffee'.repeat(9).slice(0, 56),
        filesNew: Math.round(gb * 70),
        filesChanged: 12 + i,
        files: 212_408 - i * 60,
        bytes: total,
        added: gb * 1e9,
        errors: warn ? ['/srv/jellyfin/config/log/log_20260930.log: permission denied', '/srv/immich/upload/library/tmp/.lock: file vanished'] : [],
      }
      total -= gb * 1e9
      return r
    })
    const ago = (h: number) => now - h * 3600_000
    this.clients = [
      {
        name: 'laptop',
        created: ago(24 * 90),
        warnDays: 3,
        lastAt: ago(6),
        snapshots: 32,
        size: 84e9,
        plan: { ...defaultClientPlan(), folders: ['~/Dokumente', '~/Bilder', '~/Projekte'] },
        version: 4,
        applied: { version: 4, at: ago(6) },
        changed: { by: 'ui', at: ago(24 * 3) },
        agent: true,
        lastSeen: ago(0.06),
        scannedAt: ago(5),
        runs: [{ kind: 'backup', startedAt: ago(6), endedAt: ago(6) + 95_000, status: 'ok', files: 18_204, bytes: 62e9, added: 140e6, filesNew: 31, filesChanged: 8, errors: [] }],
      },
      {
        name: 'pc-wohnzimmer',
        created: ago(24 * 200),
        warnDays: 3,
        lastAt: ago(24 * 9 + 2),
        snapshots: 41,
        size: 121e9,
        plan: { ...defaultClientPlan(), schedule: { every: 'daily', time: '20:00' } },
        version: 2,
        applied: { version: 2, at: ago(24 * 21) },
        lastSeen: ago(24 * 9 + 2),
      },
      {
        name: 'workstation',
        created: ago(24 * 30),
        lastAt: ago(1),
        snapshots: 18,
        size: 9e9,
        plan: { ...defaultClientPlan(), folders: ['~/Projekte', '~/.config'], schedule: { every: '6h', time: '00:00' } },
        version: 3,
        applied: { version: 2, at: ago(24 * 5) },
        changed: { by: 'cli', at: ago(26) },
        agent: true,
        lastSeen: ago(2),
      },
      // Connected a moment ago, no plan chosen yet.
      { name: 'mini-pc', created: ago(0.5), snapshots: 0, version: 0, applied: { version: 0, at: ago(0.4) }, agent: true, lastSeen: ago(0.1) },
    ]
    this.runs.splice(9, 0, { kind: 'check', startedAt: at(9) + 3 * 3600_000, endedAt: at(9) + 3 * 3600_000 + 840_000, status: 'ok', errors: [] })
    const keepDays = [0, 1, 2, 3, 4, 5, 6, 13, 20, 27, 33, 64, 94, 125, 155]
    this.snapshots = keepDays.map((d, i) => {
      const run = this.runs.filter((r) => r.kind === 'backup')[d]
      const time = at(d)
      const id = run?.snapshot ?? (0x31fa8d0c + d * 0x2345).toString(16).padStart(8, '0') + 'ab'.repeat(28)
      return {
        id,
        short: id.slice(0, 8),
        time,
        paths: this.plan!.paths.map((p) => (p.startsWith('volume:') ? `/var/lib/containers/storage/volumes/${p.slice(7)}/_data` : p)),
        tags: ['quadeck'],
        files: run?.files ?? 204_000 - i * 400,
        bytes: run?.bytes ?? 351e9 - i * 4e9,
        added: run?.added ?? 0.9e9,
      }
    })
  }

  async backupState(): Promise<BackupState> {
    return {
      installed: true,
      version: '0.18.1',
      ...(this.plan ? { plan: structuredClone(this.plan) } : {}),
      secretsSet: [...this.secrets],
      ...(this.running ? { running: this.running } : {}),
      next: this.plan && backupActive(this.plan) ? new Date(new Date().setHours(26, 0, 0, 0)).getTime() : undefined,
      nextCheck: this.plan && backupActive(this.plan) && this.plan.check !== 'never' ? Date.now() + 21 * DAY : undefined,
      runs: this.runs.slice(0, 30),
      snapshots: this.plan ? this.snapshots : [],
      snapshotsAt: Date.now(),
      repoSize: this.plan ? 412e9 : undefined,
      target: this.plan?.repo.kind === 'local' ? { free: 1.6e12, size: 1.8e12 } : undefined,
    }
  }

  async backupSuggest() {
    return suggestBackup(await this.quadlets(), OWN_DATA)
  }

  async backupSizes(paths: string[], excludes: string[]): Promise<BackupSizes> {
    const size = (p: string) => {
      if (p.includes('immich/upload/thumbs')) return 21e9
      if (p.includes('encoded-video')) return 9.4e9
      if (p.includes('immich/upload')) return 286e9
      if (p.includes('jellyfin/cache')) return 18e9
      if (p.includes('media')) return 3.2e12
      if (p.includes('jellyfin')) return 2.1e9
      if (p.startsWith('volume:')) return 52e6
      if (p === '/etc') return 14e6
      return 1.2e6
    }
    return { paths: paths.map((path) => ({ path, bytes: size(path) })), excludes: excludes.map((path) => ({ path, bytes: size(path) })) }
  }

  async backupDirs(path: string, compare: string[]): Promise<FolderListing> {
    const sources = (await this.backupSuggest()).paths.map((x) => x.path).filter((x) => x.startsWith('/'))
    const tree = treeDirFs([...sources, ...DEMO_DIRS], DEMO_MOUNTS)
    return dirsWithVolumes(tree, path, compare, async (c) => (c.startsWith('volume:') ? `/var/lib/containers/storage/volumes/${c.slice(7)}/_data` : c))
  }

  async backupLs(snapshot: string, dir: string): Promise<LsEntry[]> {
    if (!SNAPSHOT_ID.test(snapshot)) throw new HttpError(400, msg(m.backup_error_path, { path: dir }))
    const t = (s: string) => Date.parse(s)
    const tree: Record<string, LsEntry[]> = {
      '/': [
        { name: 'etc', path: '/etc', type: 'dir', now: 'same' },
        { name: 'srv', path: '/srv', type: 'dir', now: 'same' },
      ],
      '/srv': [
        { name: 'immich', path: '/srv/immich', type: 'dir', now: 'same' },
        { name: 'jellyfin', path: '/srv/jellyfin', type: 'dir', now: 'same' },
      ],
      '/srv/immich': [{ name: 'upload', path: '/srv/immich/upload', type: 'dir', now: 'same' }],
      '/srv/immich/upload': [
        { name: 'library', path: '/srv/immich/upload/library', type: 'dir', now: 'same' },
        { name: 'profile', path: '/srv/immich/upload/profile', type: 'dir', now: 'same' },
      ],
      '/srv/immich/upload/library': [
        { name: '2022', path: '/srv/immich/upload/library/2022', type: 'dir', mtime: t('2022-12-31T18:00:00Z'), now: 'same' },
        { name: '2023-urlaub', path: '/srv/immich/upload/library/2023-urlaub', type: 'dir', mtime: t('2023-08-14T10:00:00Z'), now: 'missing' },
        { name: '2024', path: '/srv/immich/upload/library/2024', type: 'dir', mtime: t('2024-12-30T10:00:00Z'), now: 'same' },
        { name: '2025', path: '/srv/immich/upload/library/2025', type: 'dir', mtime: t('2026-10-02T10:00:00Z'), now: 'same' },
        { name: 'IMG_4410.HEIC', path: '/srv/immich/upload/library/IMG_4410.HEIC', type: 'file', size: 3_100_000, mtime: t('2026-10-01T09:12:00Z'), now: 'same' },
        { name: 'notes.md', path: '/srv/immich/upload/library/notes.md', type: 'file', size: 4_096, mtime: t('2026-09-28T19:40:00Z'), now: 'changed' },
      ],
      '/srv/jellyfin': [{ name: 'config', path: '/srv/jellyfin/config', type: 'dir', now: 'same' }],
      '/srv/jellyfin/config': [
        { name: 'data', path: '/srv/jellyfin/config/data', type: 'dir', now: 'same' },
        { name: 'system.xml', path: '/srv/jellyfin/config/system.xml', type: 'file', size: 8_412, mtime: t('2026-09-30T08:00:00Z'), now: 'same' },
      ],
      '/etc': [
        { name: 'caddy', path: '/etc/caddy', type: 'dir', now: 'same' },
        { name: 'containers', path: '/etc/containers', type: 'dir', now: 'same' },
        { name: 'fstab', path: '/etc/fstab', type: 'file', size: 1_204, mtime: t('2026-08-11T12:00:00Z'), now: 'same' },
        { name: 'hostname', path: '/etc/hostname', type: 'file', size: 14, mtime: t('2025-03-02T12:00:00Z'), now: 'same' },
      ],
    }
    return tree[dir] ?? []
  }

  async saveBackupPlan(plan: BackupPlan, secrets: Record<string, string>) {
    for (const k of REPO_SECRETS[plan.repo.kind]) if (secrets[k]) this.secrets.add(k)
    const missing = REPO_SECRETS[plan.repo.kind].filter((k) => !this.secrets.has(k))
    if (missing.length) throw new HttpError(400, msg(m.backup_error_secretMissing, { keys: missing.join(', ') }))
    this.plan = plan
    return this.backupState()
  }

  async disableBackup() {
    this.plan = undefined
    return this.backupState()
  }

  async backupPassword() {
    if (!this.plan) throw new HttpError(409, msg(m.backup_error_notConfigured))
    return 'demo-Kx7v2QpR9mLw4ZtN8bYc3HdJ6sFg1Ae5'
  }

  async startBackup(kind: 'backup' | 'check') {
    if (!this.plan) throw new HttpError(409, msg(m.backup_error_notConfigured))
    if (kind === 'backup' && !backupActive(this.plan)) throw new HttpError(409, msg(m.backup_error_noFolders))
    this.running = kind
    setTimeout(() => {
      this.running = undefined
      const now = Date.now()
      const id = randomBytes(32).toString('hex')
      this.runs.unshift(
        kind === 'backup'
          ? { kind, startedAt: now - 4000, endedAt: now, status: 'ok', snapshot: id, filesNew: 3, filesChanged: 2, files: 212_411, bytes: 371.2e9, added: 12e6, errors: [] }
          : { kind, startedAt: now - 4000, endedAt: now, status: 'ok', errors: [] },
      )
      if (kind === 'backup') this.snapshots.unshift({ id, short: id.slice(0, 8), time: now, paths: this.snapshots[0]?.paths ?? [], tags: ['quadeck'], files: 212_411, bytes: 371.2e9, added: 12e6 })
    }, 1500)
  }

  async backupDump(_snapshot: string, path: string) {
    return new Response(`Demo: content of ${path} from the backup\n`, { headers: { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${basename(path)}"` } })
  }

  async targetState(): Promise<TargetState> {
    return { ...(this.targetConfig ? { config: { ...this.targetConfig } } : {}), clients: structuredClone(this.clients), ...(this.targetConfig ? { disk: { free: 2.9e12, size: 4e12 } } : {}) }
  }
  async saveTarget(config: TargetConfig) {
    this.targetConfig = config
    return targetQuadlet(config)
  }
  async clearTarget() {
    this.targetConfig = undefined
  }
  async addClient(name: string, warnDays: number | undefined) {
    if (!CLIENT_NAME.test(name)) throw new HttpError(400, msg(m.backup_error_clientName))
    if (!this.targetConfig) throw new HttpError(409, msg(m.backup_error_noTarget))
    if (this.clients.some((c) => c.name === name)) throw new HttpError(409, msg(m.backup_error_clientExists, { name }))
    this.clients.push({ name, created: Date.now(), ...(warnDays ? { warnDays } : {}), snapshots: 0 })
    return { password: accessPassword() }
  }
  async updateClient(name: string, change: { warnDays?: number | null; disabled?: boolean }) {
    const c = this.clients.find((x) => x.name === name)
    if (!c) throw new HttpError(404, msg(m.backup_error_clientUnknown, { name }))
    if (change.warnDays !== undefined) {
      if (change.warnDays === null) delete c.warnDays
      else c.warnDays = change.warnDays
    }
    if (change.disabled !== undefined) {
      if (change.disabled) c.disabled = true
      else delete c.disabled
    }
    return this.targetState()
  }
  async renewClient(name: string) {
    if (!this.clients.some((x) => x.name === name)) throw new HttpError(404, msg(m.backup_error_clientUnknown, { name }))
    this.links.drop(name)
    return { password: accessPassword() }
  }
  async removeClient(name: string) {
    this.clients = this.clients.filter((c) => c.name !== name)
    this.links.drop(name)
    return this.targetState()
  }
  private links = new LinkStore()
  private client(name: string) {
    const c = this.clients.find((x) => x.name === name)
    if (!c) throw new HttpError(404, msg(m.backup_error_clientUnknown, { name }))
    return c
  }
  async setClientPlan(name: string, plan: ClientPlan, by: Exclude<ClientChangedBy, 'client'> = 'ui') {
    const c = this.client(name)
    c.plan = plan
    c.version = (c.version ?? 0) + 1
    c.changed = { by, at: Date.now() }
    return this.targetState()
  }
  /** The demo's computers do what they are asked a few seconds later, as if their agent timer had fired. */
  async clientAction(name: string, action: ClientAction) {
    const c = this.client(name)
    if (action === 'run' && !c.plan) throw new HttpError(409, msg(m.backup_error_clientNoPlan, { name }))
    c.actions = queueAction(c.actions, action)
    if (c.lastSeen !== undefined && !c.disabled)
      setTimeout(() => {
        const now = Date.now()
        const todo = c.actions ?? []
        delete c.actions
        c.lastSeen = now
        if (c.plan && (c.version ?? 0) !== c.applied?.version) c.applied = { version: c.version ?? 0, at: now }
        if (todo.includes('scan')) c.scannedAt = now
        if (todo.includes('run')) {
          const run: BackupRun = { kind: 'backup', startedAt: now - 60_000, endedAt: now, status: 'ok', files: 18_230, bytes: 62.1e9, added: 24e6, filesNew: 5, filesChanged: 3, errors: [] }
          c.runs = [run, ...(c.runs ?? [])].slice(0, MAX_CLIENT_RUNS)
          c.lastAt = now
          c.snapshots = (c.snapshots ?? 0) + 1
        }
      }, 3000)
    return this.targetState()
  }
  async clientLink(name: string, quadeckUrl: string, caFor?: CaFor) {
    if (!this.clients.some((x) => x.name === name)) throw new HttpError(404, msg(m.backup_error_clientUnknown, { name }))
    const ca = this.targetConfig ? await linkCa(caFor, quadeckUrl, clientRepo(this.targetConfig, name)) : undefined
    return linkReply(this.links.create(name, quadeckUrl, Date.now(), ca), ca)
  }
  private agentTokens = new Map<string, string>()
  private inventories = new Map<string, ClientInventory>([['laptop', DEMO_INVENTORY()]])
  async redeemClientLink(token: string) {
    const link = this.links.get(token, async () => '')
    const c = link && this.clients.find((x) => x.name === link.name)
    if (!link || !c || !this.targetConfig) return undefined
    c.version ??= 0
    const { agentToken } = link.creds
    this.agentTokens.set(c.name, agentToken)
    c.agent = true
    // As if the computer ran the script: it connects a moment later (and that ends the link).
    setTimeout(() => {
      if (this.agentTokens.get(c.name) !== agentToken) return
      c.lastSeen = Date.now()
      c.applied = { version: c.version ?? 0, at: Date.now() }
      this.links.settle(c.name, agentToken)
      if (!this.inventories.has(c.name)) this.inventories.set(c.name, DEMO_INVENTORY())
      c.scannedAt = Date.now()
    }, 2000)
    return clientScript({
      agentToken,
      name: c.name,
      repo: clientRepo(this.targetConfig, c.name),
      user: c.name,
      access: link.creds.access,
      appendOnly: this.targetConfig.appendOnly,
      plan: c.plan,
      version: c.version,
      quadeckUrl: link.url,
      ca: link.ca?.ca.pem,
      resticCa: link.ca?.restic,
    })
  }
  async clientInventory(name: string) {
    return this.inventories.get(name) ?? null
  }
  async clientAgent(name: string, token: string, kind: AgentKind, body: string): Promise<AgentReply> {
    const c = this.clients.find((x) => x.name === name)
    if (!c || this.agentTokens.get(name) !== token) throw new HttpError(401, 'unknown client or token – run the setup command from Quadeck again')
    c.lastSeen = Date.now()
    this.links.settle(name, token)
    return agentReply(c, kind, body, this.targetConfig?.appendOnly ?? false, (inventory) => this.inventories.set(name, inventory))
  }
}
