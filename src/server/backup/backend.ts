// Server backups with restic. SystemBackup works on the host (root helper or a
// single root process, and `quadeck backup run|check` started by its timer).
// Its parts: contract.ts (what a backend offers), target.ts with agent.ts and links.ts (backups of
// other computers), demo.ts (FixtureBackup).
//
// Everything lives in one root-only directory (QUADECK_BACKUP_DIR, default
// /var/lib/quadeck-helper/backup): plan.json, the repository password, the
// credentials (env), the exclude file, the run records and a cache of the
// snapshot list. The schedule is a pair of systemd units in /etc/systemd/system.

import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { m } from '~/paraglide/messages'
import {
  absPathProblem,
  BACKUP_TIMER,
  BACKUP_UNIT,
  type BackupPlan,
  type BackupRun,
  type BackupSizes,
  type BackupSnapshot,
  type BackupState,
  backupActive,
  backupArgs,
  backupRunFrom,
  backupUnits,
  CHECK_TIMER,
  CHECK_UNIT,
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
  VOLUME_PATH,
} from '~/shared/backup'
import { localize, msg } from '~/shared/i18n'
import { writeFileAtomic } from '../atomic'
import { HttpError } from '../auth'
import { type ExecResult, run } from '../exec'
import type { PodmanAdmin } from '../quadlets/backend'
import { type BackupBackend, OWN_DATA } from './contract'
import { dirsWithVolumes, systemDirFs } from './dirs'
import { parseEnvFile, readJson, writePrivate } from './files'
import { BackupTarget, type Exec } from './target'

export interface RestoreSpec {
  snapshot: string
  paths: string[]
  /** Absent: back to where the files came from. */
  target?: string
  /** Units stopped during an in-place restore. */
  stop: string[]
}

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

const NO_REPO = /Is there a repository|does not exist|no such file or directory|unable to open config|NoSuchBucket|NoSuchKey|404/i

export class SystemBackup extends BackupTarget implements BackupBackend {
  private unitDir: string
  private self: string[]
  private quadlets: () => Promise<{ name: string; content: string }[]>
  private log: (line: string) => void

  constructor(o: SystemBackupOptions = {}) {
    super(o.dir ?? (process.env.QUADECK_BACKUP_DIR?.trim() || join(process.env.STATE_DIRECTORY?.split(':')[0] || '/var/lib/quadeck-helper', 'backup')), o.exec ?? run)
    this.unitDir = o.unitDir ?? '/etc/systemd/system'
    this.self = o.self ?? ['/usr/local/bin/quadeck']
    this.quadlets = o.quadlets ?? (async () => [])
    // The journal of the unit: in English, stored texts stay language-neutral.
    this.log = o.log ?? ((l) => console.log(localize(l, 'en')))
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
