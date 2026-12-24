// Server backups with restic: the plan, its checks and everything derived from
// it (exclude file, restic arguments, systemd units), suggestions from the
// Quadlets, and restic's JSON output. No I/O here.

import { m } from '~/paraglide/messages'
import { msg } from './i18n'
import { quadletMounts, quadletType, quadletUnit, quadletValues } from './quadlets'

export type RepoKind = 'local' | 'sftp' | 's3' | 'b2' | 'rest'
export const REPO_KINDS: RepoKind[] = ['local', 'sftp', 's3', 'b2', 'rest']

/** Credentials per target, written to a root-only env file, never into the plan. */
export const REPO_SECRETS: Record<RepoKind, string[]> = {
  local: [],
  sftp: [],
  s3: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'],
  b2: ['B2_ACCOUNT_ID', 'B2_ACCOUNT_KEY'],
  rest: ['RESTIC_REST_USERNAME', 'RESTIC_REST_PASSWORD'],
}

export type ExcludePreset = 'caches' | 'temp' | 'logs' | 'nobackup'
export const EXCLUDE_PRESETS: ExcludePreset[] = ['caches', 'temp', 'logs', 'nobackup']
export const DEFAULT_PRESETS: ExcludePreset[] = ['caches', 'temp', 'nobackup']

/** Patterns of the presets that are plain exclude lines (caches and .nobackup are flags). */
export const PRESET_PATTERNS: Record<ExcludePreset, string[]> = {
  caches: [],
  temp: ['*.tmp', '*.part', '*.swp', '.~lock.*'],
  logs: ['*.log'],
  nobackup: [],
}

export type BackupEvery = 'daily' | '6h' | 'weekly'
export type CheckEvery = 'monthly' | 'weekly' | 'never'

export interface BackupPlan {
  repo: { kind: RepoKind; location: string }
  /** Host paths, or `volume:<name>` for a podman volume (resolved at run time). */
  paths: string[]
  exclude: {
    presets: ExcludePreset[]
    /** Concrete directories chosen to leave out, and the local target when a chosen folder holds it. */
    dirs: string[]
    /** restic patterns, one per line. */
    patterns: string[]
    maxSizeGB?: number
  }
  /** Units stopped while the backup runs (databases), started again afterwards. */
  stop: string[]
  schedule: { every: BackupEvery; time: string }
  /** restic forget: one snapshot per day/week/month/year for the last N of them. */
  keep: { daily: number; weekly: number; monthly: number; yearly?: number }
  check: CheckEvery
  /** The user confirmed they keep the repository password somewhere else. */
  passwordSaved: boolean
}

export interface BackupRun {
  kind: 'backup' | 'check'
  startedAt: number
  endedAt: number
  /** warning: done, but some files could not be read. */
  status: 'ok' | 'warning' | 'failed'
  snapshot?: string
  filesNew?: number
  filesChanged?: number
  files?: number
  bytes?: number
  added?: number
  /** Unreadable files and the like, at most 20. */
  errors: string[]
  message?: string
}

export interface BackupSnapshot {
  id: string
  short: string
  time: number
  paths: string[]
  tags: string[]
  /** From our own run record (restic < 0.17 has no summary in the snapshot). */
  files?: number
  bytes?: number
  added?: number
}

export interface BackupState {
  installed: boolean
  version?: string
  plan?: BackupPlan
  /** Names of the credentials that are set (values never leave the helper). */
  secretsSet: string[]
  running?: 'backup' | 'check'
  next?: number
  nextCheck?: number
  runs: BackupRun[]
  snapshots: BackupSnapshot[]
  snapshotsAt?: number
  repoSize?: number
  /** Local target: the file system it lives on. */
  target?: { free: number; size: number }
  /** Reading the repository failed (offline target, wrong password …). */
  repoError?: string
}

export interface LsEntry {
  name: string
  path: string
  type: 'dir' | 'file' | 'symlink' | 'other'
  size?: number
  mtime?: number
  /** Compared with the server today. */
  now?: 'same' | 'changed' | 'missing'
}

export interface BackupSuggestion {
  /**
   * `reason`: why a path is not preselected – a very broad folder (`/mnt`, a whole home), one that
   * holds other suggestions, or one that looks like media or downloads.
   */
  paths: { path: string; from: string; checked: boolean; readOnly?: boolean; reason?: 'broad' | 'contains' | 'media' }[]
  /** Directories an app can rebuild by itself (transcodes, thumbnails). */
  excludes: { path: string; label: string; from: string }[]
  stop: { unit: string; from: string; database: boolean }[]
}

/** One folder in the folder browser of the backup setup (names only, never file contents). */
export interface FolderListing {
  /** The folder shown: the one asked for, or its closest existing parent (`missing`). */
  path: string
  /** Sub-folders by name, sorted; hidden ones last. */
  dirs: string[]
  /** The asked-for folder does not exist (yet); restic creates the last part of a target itself. */
  missing?: boolean
  /** The file system the folder is on. */
  disk?: { mount: string; size: number; free: number }
  /** Of the paths compared with: those on the same file system as this folder. */
  sameDisk: string[]
  /** A client's scan: the size of sub-folders, what they are (caches, dev …), and when it was taken. */
  sizes?: Record<string, number>
  marks?: Record<string, string[]>
  scannedAt?: number
}

export interface BackupSizes {
  paths: { path: string; bytes?: number }[]
  excludes: { path: string; bytes?: number }[]
}

const CTRL = /[\x00-\x1f\x7f]/
export const VOLUME_PATH = /^volume:[A-Za-z0-9][A-Za-z0-9_.-]{0,200}$/
export const SNAPSHOT_ID = /^([0-9a-f]{8,64}|latest)$/
export const STOP_UNIT = /^[A-Za-z0-9:_.\\@-]{1,200}\.service$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const SECRET_VALUE = /^[^\x00-\x1f\x7f]{0,500}$/

/** An absolute, normalized path without control characters; `/` itself is not allowed. */
export function absPathProblem(p: unknown): string | undefined {
  if (typeof p !== 'string' || !p.startsWith('/') || p.length > 1024 || CTRL.test(p)) return msg(m.backup_error_path, { path: String(p) })
  if (p === '/' || p.endsWith('/') || p.split('/').some((s, i) => i > 0 && (s === '' || s === '.' || s === '..'))) return msg(m.backup_error_path, { path: p })
  return undefined
}

const inside = (child: string, parent: string) => child === parent || child.startsWith(`${parent}/`)

export function repoProblem(kind: RepoKind, location: string): string | undefined {
  if (!location || location.length > 500 || CTRL.test(location) || /\s/.test(location)) return msg(m.backup_error_repo)
  switch (kind) {
    case 'local':
      return absPathProblem(location)
    case 'sftp':
      // User and host start with a letter or digit: ssh must never see them as an option (-oProxyCommand …).
      return /^([A-Za-z0-9][A-Za-z0-9._-]*@)?[A-Za-z0-9][A-Za-z0-9.-]*:.+$/.test(location) ? undefined : msg(m.backup_error_repo)
    case 's3':
      return /^[A-Za-z0-9][A-Za-z0-9.-]*(:\d+)?\/[A-Za-z0-9._-]+(\/.*)?$/.test(location) ? undefined : msg(m.backup_error_repo)
    case 'b2':
      return /^[A-Za-z0-9][A-Za-z0-9-]*:.*$/.test(location) ? undefined : msg(m.backup_error_repo)
    case 'rest':
      return /^https?:\/\/[^@/\s]+(\/.*)?$/.test(location) ? undefined : msg(m.backup_error_repo)
  }
}

/**
 * What keeps a chosen folder out of the plan, shown at the folder: not a usable path, or it is the
 * local target or lies inside it. A folder that holds the target is fine: the target is left out.
 */
export function backupPathProblem(p: unknown, repo: BackupPlan['repo']): string | undefined {
  if (typeof p === 'string' && VOLUME_PATH.test(p)) return undefined
  const pr = absPathProblem(p)
  if (pr) return pr
  if (repo.kind === 'local' && repo.location && inside(p as string, repo.location)) return msg(m.backup_error_insideRepo, { path: p as string })
  return undefined
}

/** The chosen folder holds the local target, which the plan then leaves out (exclude.dirs). */
export const holdsRepo = (p: string, repo: BackupPlan['repo']) => repo.kind === 'local' && !!repo.location && p.startsWith('/') && p !== repo.location && inside(repo.location, p)

/** A plan with folders runs on its schedule; without any (only the target set up so far) no timer runs. */
export const backupActive = (plan: Pick<BackupPlan, 'paths'>) => plan.paths.length > 0

/** The plan from the web app, checked. Everything that ends up in a unit or a restic argument passes here. */
export function parseBackupPlan(v: unknown): { plan?: BackupPlan; error?: string } {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const repo = (o.repo && typeof o.repo === 'object' ? o.repo : {}) as Record<string, unknown>
  const kind = repo.kind as RepoKind
  if (!REPO_KINDS.includes(kind)) return { error: msg(m.backup_error_repo) }
  const location = typeof repo.location === 'string' ? repo.location.trim() : ''
  const rp = repoProblem(kind, location)
  if (rp) return { error: rp }

  // No folders is a plan too: only the target is set up so far, and no timer runs (backupActive).
  const paths = Array.isArray(o.paths) ? [...new Set(o.paths as unknown[])] : []
  if (paths.length > 50) return { error: msg(m.backup_error_tooMany) }
  for (const p of paths) {
    const pr = backupPathProblem(p, { kind, location })
    if (pr) return { error: pr }
  }

  const ex = (o.exclude && typeof o.exclude === 'object' ? o.exclude : {}) as Record<string, unknown>
  const presets = (Array.isArray(ex.presets) ? ex.presets : []).filter((x): x is ExcludePreset => EXCLUDE_PRESETS.includes(x as ExcludePreset))
  const dirs = Array.isArray(ex.dirs) ? [...new Set(ex.dirs as unknown[])] : []
  if (dirs.length > 50) return { error: msg(m.backup_error_tooMany) }
  for (const d of dirs) {
    const pr = absPathProblem(d)
    if (pr) return { error: pr }
  }
  // A chosen folder holds the local target: restic must not back up its own repository.
  if ((paths as string[]).some((p) => holdsRepo(p, { kind, location })) && !dirs.includes(location)) dirs.push(location)
  const patterns = (Array.isArray(ex.patterns) ? ex.patterns : []).map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean)
  if (patterns.length > 200 || patterns.some((x) => x.length > 300 || CTRL.test(x))) return { error: msg(m.backup_error_pattern) }
  let maxSizeGB: number | undefined
  if (ex.maxSizeGB !== undefined && ex.maxSizeGB !== null) {
    maxSizeGB = Number(ex.maxSizeGB)
    if (!Number.isFinite(maxSizeGB) || maxSizeGB <= 0 || maxSizeGB > 100_000) return { error: msg(m.backup_error_maxSize) }
  }

  const stop = Array.isArray(o.stop) ? [...new Set(o.stop as unknown[])] : []
  if (stop.length > 30 || !stop.every((u) => typeof u === 'string' && STOP_UNIT.test(u) && !u.startsWith('-'))) return { error: msg(m.backup_error_unit) }

  const sched = (o.schedule && typeof o.schedule === 'object' ? o.schedule : {}) as Record<string, unknown>
  const every = sched.every as BackupEvery
  if (!['daily', '6h', 'weekly'].includes(every) || typeof sched.time !== 'string' || !TIME.test(sched.time)) return { error: msg(m.backup_error_schedule) }

  const k = (o.keep && typeof o.keep === 'object' ? o.keep : {}) as Record<string, unknown>
  const num = (x: unknown) => (Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 1000 ? (x as number) : NaN)
  const yearly = k.yearly === undefined || k.yearly === null ? 0 : num(k.yearly)
  const keep = { daily: num(k.daily), weekly: num(k.weekly), monthly: num(k.monthly), ...(yearly ? { yearly } : {}) }
  if ([...Object.values(keep), yearly].some(Number.isNaN) || keep.daily + keep.weekly + keep.monthly + yearly === 0) return { error: msg(m.backup_error_keep) }

  const check = (['monthly', 'weekly', 'never'].includes(o.check as string) ? o.check : 'monthly') as CheckEvery
  return {
    plan: {
      repo: { kind, location },
      paths: paths as string[],
      exclude: { presets, dirs: dirs as string[], patterns, ...(maxSizeGB ? { maxSizeGB } : {}) },
      stop: stop as string[],
      schedule: { every, time: sched.time },
      keep,
      check,
      passwordSaved: o.passwordSaved === true,
    },
  }
}

/** Credentials from the web app: only the names the target needs; an empty value keeps the stored one. */
export function parseSecrets(kind: RepoKind, v: unknown): { secrets?: Record<string, string>; error?: string } {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const out: Record<string, string> = {}
  for (const key of REPO_SECRETS[kind]) {
    const val = o[key]
    if (val === undefined || val === '') continue
    if (typeof val !== 'string' || !SECRET_VALUE.test(val)) return { error: msg(m.backup_error_secret, { key }) }
    out[key] = val
  }
  return { secrets: out }
}

export function repoString(r: BackupPlan['repo']): string {
  return r.kind === 'local' ? r.location : `${r.kind}:${r.location}`
}

/** Lines of the exclude file restic reads with --exclude-file. */
export function excludeFile(plan: BackupPlan): string {
  const lines = ['# Written by Quadeck – changes are overwritten', ...plan.exclude.presets.flatMap((p) => PRESET_PATTERNS[p]), ...plan.exclude.dirs, ...plan.exclude.patterns]
  return `${lines.join('\n')}\n`
}

/** restic's size for --exclude-larger-than: whole MiB (restic refuses a fraction like 1.5G). */
export const sizeArg = (gb: number) => `${Math.max(1, Math.round(gb * 1024))}M`

/** `restic backup` arguments after the command (paths already resolved). */
export function backupArgs(plan: BackupPlan, excludeFilePath: string, paths: string[]): string[] {
  return [
    '--json',
    '--tag',
    'quadeck',
    '--exclude-file',
    excludeFilePath,
    ...(plan.exclude.presets.includes('caches') ? ['--exclude-caches'] : []),
    ...(plan.exclude.presets.includes('nobackup') ? ['--exclude-if-present', '.nobackup'] : []),
    ...(plan.exclude.maxSizeGB ? ['--exclude-larger-than', sizeArg(plan.exclude.maxSizeGB)] : []),
    '--',
    ...paths,
  ]
}

export function forgetArgs(plan: BackupPlan): string[] {
  const k = plan.keep
  return [
    '--tag',
    'quadeck',
    '--prune',
    ...(k.daily ? ['--keep-daily', String(k.daily)] : []),
    ...(k.weekly ? ['--keep-weekly', String(k.weekly)] : []),
    ...(k.monthly ? ['--keep-monthly', String(k.monthly)] : []),
    ...(k.yearly ? ['--keep-yearly', String(k.yearly)] : []),
  ]
}

/** The retention choices of the setup; anything else is "own values". */
export const RETENTION_PRESETS = {
  week: { daily: 7, weekly: 0, monthly: 0 },
  year: { daily: 7, weekly: 4, monthly: 12 },
  years: { daily: 7, weekly: 4, monthly: 12, yearly: 10 },
} as const satisfies Record<string, BackupPlan['keep']>
export type RetentionPreset = keyof typeof RETENTION_PRESETS

export function retentionPreset(keep: BackupPlan['keep']): RetentionPreset | 'custom' {
  const same = (a: BackupPlan['keep'], b: BackupPlan['keep']) => a.daily === b.daily && a.weekly === b.weekly && a.monthly === b.monthly && (a.yearly ?? 0) === (b.yearly ?? 0)
  return (Object.keys(RETENTION_PRESETS) as RetentionPreset[]).find((k) => same(keep, RETENTION_PRESETS[k])) ?? 'custom'
}

/**
 * The snapshots the retention keeps with one backup a day, as days back, by the rule that keeps
 * them first: the newest per day, per week, per month, per year (restic counts a snapshot once,
 * even when two rules keep it).
 */
export function retentionPoints(keep: BackupPlan['keep']): { daysAgo: number; rule: 'daily' | 'weekly' | 'monthly' | 'yearly' }[] {
  const out = new Map<number, 'daily' | 'weekly' | 'monthly' | 'yearly'>()
  const rules = [
    ['daily', keep.daily, 1],
    ['weekly', keep.weekly, 7],
    ['monthly', keep.monthly, 30],
    ['yearly', keep.yearly ?? 0, 365],
  ] as const
  for (const [rule, n, step] of rules) for (let i = 0; i < Math.min(n, 1000); i++) if (!out.has(i * step)) out.set(i * step, rule)
  return [...out].map(([daysAgo, rule]) => ({ daysAgo, rule })).sort((a, b) => a.daysAgo - b.daysAgo)
}

/** How many snapshots the retention keeps and how far back the oldest goes, in days. */
export function retentionEstimate(keep: BackupPlan['keep']): { count: number; days: number } {
  const points = retentionPoints(keep)
  return { count: points.length, days: points.at(-1)?.daysAgo ?? 0 }
}

export function onCalendar(s: BackupPlan['schedule']): string {
  const [h, m] = s.time.split(':').map(Number) as [number, number]
  const hh = String(h).padStart(2, '0')
  const mm = String(m).padStart(2, '0')
  if (s.every === '6h') return `*-*-* ${h % 6}/6:${mm}:00`
  if (s.every === 'weekly') return `Sun *-*-* ${hh}:${mm}:00`
  return `*-*-* ${hh}:${mm}:00`
}

/** When the timer fires next (OnCalendar of the schedule), in local time. */
export function nextBackupRun(s: BackupPlan['schedule'], now: Date): number {
  const [h, min] = s.time.split(':').map(Number) as [number, number]
  const hours = s.every === '6h' ? [0, 6, 12, 18].map((o) => (h % 6) + o) : [h]
  for (let day = 0; day <= 7; day++) {
    const d = new Date(now)
    d.setDate(d.getDate() + day)
    if (s.every === 'weekly' && d.getDay() !== 0) continue
    for (const hour of hours) {
      d.setHours(hour, min, 0, 0)
      if (d.getTime() > now.getTime()) return d.getTime()
    }
  }
  return now.getTime()
}

/** The check runs at the backup time plus three hours, on the first of the month or on Sundays. */
export function checkCalendar(plan: BackupPlan): string | undefined {
  if (plan.check === 'never') return undefined
  const [h, m] = plan.schedule.time.split(':').map(Number) as [number, number]
  const t = `${String((h + 3) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`
  return plan.check === 'weekly' ? `Sun *-*-* ${t}` : `*-*-01 ${t}`
}

export const BACKUP_UNIT = 'quadeck-backup.service'
export const BACKUP_TIMER = 'quadeck-backup.timer'
export const CHECK_UNIT = 'quadeck-backup-check.service'
export const CHECK_TIMER = 'quadeck-backup-check.timer'

const quoteArg = (a: string) => (/^[A-Za-z0-9_./=:@%+-]+$/.test(a) ? a : `"${a.replace(/(["\\])/g, '\\$1')}"`)

/** Unit files for /etc/systemd/system: the backup and, unless off, the check, each with a timer. */
export function backupUnits(plan: BackupPlan, self: string[], dir?: string): Record<string, string | null> {
  const exec = (cmd: string) => [...self, 'backup', cmd].map(quoteArg).join(' ')
  const service = (what: string, cmd: string) =>
    `# Written by Quadeck (Backups page) – changes are overwritten\n[Unit]\nDescription=Quadeck: ${what}\nWants=network-online.target\nAfter=network-online.target\n\n[Service]\nType=oneshot\n${dir ? `Environment=${quoteArg(`QUADECK_BACKUP_DIR=${dir}`)}\n` : ''}ExecStart=${exec(cmd)}\nNice=10\nIOSchedulingClass=idle\n`
  const timer = (what: string, cal: string) =>
    `# Written by Quadeck (Backups page) – changes are overwritten\n[Unit]\nDescription=Quadeck: ${what}\n\n[Timer]\nOnCalendar=${cal}\nPersistent=true\nRandomizedDelaySec=5min\n\n[Install]\nWantedBy=timers.target\n`
  const check = checkCalendar(plan)
  return {
    [BACKUP_UNIT]: service('backup (restic)', 'run'),
    [BACKUP_TIMER]: timer('backup schedule', onCalendar(plan.schedule)),
    [CHECK_UNIT]: check ? service('check the backup repository (restic)', 'check') : null,
    [CHECK_TIMER]: check ? timer('backup check schedule', check) : null,
  }
}

// ---------- suggestions from the Quadlets ----------

const DATABASE_IMAGE = /postgres|postgis|pgvecto|mariadb|mysql|mongo|influxdb|couchdb/i
const SKIP_SOURCES = /^\/(run|dev|proc|sys|tmp)(\/|$)|^\/var\/run(\/|$)|\.sock$/

/** Directories an app rebuilds by itself: [image pattern, path inside the container, sub-directory, label key]. */
const REBUILDABLE: { image: RegExp; dest: string[]; sub: string[]; label: () => string }[] = [
  { image: /jellyfin/i, dest: ['/cache'], sub: [''], label: () => msg(m.backup_app_jellyfinCache) },
  { image: /immich-server|immich-app\/immich$/i, dest: ['/usr/src/app/upload', '/data'], sub: ['thumbs', 'encoded-video'], label: () => msg(m.backup_app_immichThumbs) },
]

/** Last folder names of media and download libraries: big, and usually replaceable. */
const MEDIA_DIR = /^(movies|films?|filme|tv|tvshows|tv-shows|series|serien|shows|music|musik|media|medien|videos?|downloads?|torrents?)$/i

/** Why a suggested folder should not be preselected, if it should not. */
function broadReason(path: string, from: string, all: { path: string; from: string }[]): 'broad' | 'contains' | 'media' | undefined {
  if (path.split('/').length <= 2 || /^\/home\/[^/]+$/.test(path)) return 'broad' // /mnt, /srv, /home/tristan
  // Holds folders of other containers (an app's own sub-folder, like its cache, is fine).
  if (all.some((q) => q.from !== from && q.path.startsWith(`${path}/`))) return 'contains'
  if (path.split('/').some((seg) => MEDIA_DIR.test(seg))) return 'media'
  return undefined
}

/** `own`: Quadeck's own data directories on this host. */
export function suggestBackup(files: { name: string; content: string }[], own: string[] = []): BackupSuggestion {
  const paths: BackupSuggestion['paths'] = []
  const excludes: BackupSuggestion['excludes'] = []
  const stop: BackupSuggestion['stop'] = []
  const seen = new Set<string>()
  for (const f of files.filter((x) => quadletType(x.name) === 'container').sort((a, b) => a.name.localeCompare(b.name))) {
    const from = f.name
      .split('/')
      .pop()!
      .replace(/\.container$/, '')
    const image = quadletValues(f.content, 'Container', 'Image')[0] ?? ''
    const mounts = quadletMounts(f.content, 'Container', files)
    for (const mnt of mounts) {
      const rebuild = REBUILDABLE.find((r) => r.image.test(image) && r.dest.includes(mnt.dest.replace(/\/$/, '')))
      if (mnt.kind === 'bind') {
        if (!mnt.source.startsWith('/') || SKIP_SOURCES.test(mnt.source) || absPathProblem(mnt.source.replace(/\/$/, ''))) continue
        // System files handed in read-only (/etc/localtime …): part of the system, not of the app.
        if (mnt.readOnly && /^\/(etc|usr)\//.test(mnt.source)) continue
        const source = mnt.source.replace(/\/$/, '')
        if (rebuild) {
          for (const sub of rebuild.sub) excludes.push({ path: sub ? `${source}/${sub}` : source, label: rebuild.label(), from })
          if (rebuild.sub.includes('')) continue // the whole mount is rebuildable
        }
        if (seen.has(source)) continue
        seen.add(source)
        paths.push({ path: source, from, checked: !mnt.readOnly, ...(mnt.readOnly ? { readOnly: true } : {}) })
      } else {
        const path = `volume:${mnt.source}`
        if (!VOLUME_PATH.test(path) || seen.has(path)) continue
        seen.add(path)
        paths.push({ path, from, checked: !rebuild?.sub.includes('') })
      }
    }
    stop.push({ unit: quadletUnit(f.name), from, database: DATABASE_IMAGE.test(image) })
  }
  for (const p of paths) {
    if (!p.path.startsWith('/') || p.readOnly) continue
    const reason = broadReason(p.path, p.from, paths)
    if (reason) Object.assign(p, { checked: false, reason })
  }
  paths.push({ path: '/etc', from: 'System', checked: true })
  for (const path of own) if (!seen.has(path)) paths.push({ path, from: 'Quadeck', checked: true })
  return { paths, excludes, stop }
}

/**
 * The plan the setup starts with: only a target, no folders yet. With suggestions (`quadeck backup
 * plan draft` for agents) the suggested folders; excluded folders stay the ones chosen by hand.
 */
export function defaultPlan(s?: BackupSuggestion): BackupPlan {
  return {
    repo: { kind: 'local', location: '' },
    paths: s ? s.paths.filter((p) => p.checked).map((p) => p.path) : [],
    exclude: { presets: [...DEFAULT_PRESETS], dirs: [], patterns: [] },
    stop: [],
    schedule: { every: 'daily', time: '02:00' },
    keep: { ...RETENTION_PRESETS.year },
    check: 'monthly',
    passwordSaved: false,
  }
}

// ---------- restic output ----------

const jsonLines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'))
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as Record<string, unknown>]
      } catch {
        return []
      }
    })

/** `restic backup --json`: the summary and the errors. */
export function parseBackupOutput(stdout: string): { summary?: Record<string, number | string>; errors: string[] } {
  let summary: Record<string, number | string> | undefined
  const errors: string[] = []
  for (const o of jsonLines(stdout)) {
    if (o.message_type === 'summary') summary = o as Record<string, number | string>
    else if (o.message_type === 'error' && errors.length < 20) {
      const e = o.error as { message?: string } | undefined
      errors.push([o.item, e?.message].filter(Boolean).join(': ') || String(o.during ?? 'error'))
    }
  }
  return { summary, errors }
}

/** The run record for `restic backup` with its exit code (3: done, some files unreadable). */
export function backupRunFrom(code: number, stdout: string, stderr: string, startedAt: number, endedAt: number): BackupRun {
  const { summary, errors } = parseBackupOutput(stdout)
  const n = (k: string) => (typeof summary?.[k] === 'number' ? (summary[k] as number) : undefined)
  const ok = code === 0 || (code === 3 && !!summary)
  const lastErr = stderr.trim().split('\n').filter(Boolean).pop()
  return {
    kind: 'backup',
    startedAt,
    endedAt,
    status: !ok ? 'failed' : code === 3 || errors.length ? 'warning' : 'ok',
    ...(summary?.snapshot_id ? { snapshot: String(summary.snapshot_id) } : {}),
    filesNew: n('files_new'),
    filesChanged: n('files_changed'),
    files: n('total_files_processed'),
    bytes: n('total_bytes_processed'),
    added: n('data_added'),
    errors,
    ...(!ok ? { message: lastErr || `restic exited ${code}` } : {}),
  }
}

/** `restic snapshots --json`, newest first, with sizes from our run records. */
export function parseSnapshots(json: string, runs: BackupRun[] = []): BackupSnapshot[] {
  let list: Record<string, unknown>[]
  try {
    list = JSON.parse(json) as Record<string, unknown>[]
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  const byId = new Map(runs.filter((r) => r.snapshot).map((r) => [r.snapshot!, r]))
  return list
    .filter((s) => typeof s.id === 'string')
    .map((s) => {
      const id = s.id as string
      const sum = (s.summary ?? {}) as Record<string, number>
      const run = byId.get(id) ?? [...byId.entries()].find(([k]) => id.startsWith(k) || k.startsWith(id))?.[1]
      return {
        id,
        short: (s.short_id as string) ?? id.slice(0, 8),
        time: Date.parse(s.time as string),
        paths: (s.paths as string[]) ?? [],
        tags: (s.tags as string[]) ?? [],
        files: sum.total_files_processed ?? run?.files,
        bytes: sum.total_bytes_processed ?? run?.bytes,
        added: sum.data_added ?? run?.added,
      }
    })
    .sort((a, b) => b.time - a.time)
}

/** `restic ls --json <snapshot> <dir>`: the direct children of dir. */
export function parseLs(stdout: string, dir: string): LsEntry[] {
  const base = dir === '/' ? '' : dir.replace(/\/$/, '')
  return jsonLines(stdout)
    .filter((o) => (o.struct_type === 'node' || o.message_type === 'node' || (o.path && o.name && !o.struct_type)) && typeof o.path === 'string')
    .filter((o) => {
      const p = o.path as string
      return p !== base && p.slice(0, p.lastIndexOf('/')) === base
    })
    .map((o) => ({
      name: o.name as string,
      path: o.path as string,
      type: (['dir', 'file', 'symlink'].includes(o.type as string) ? o.type : 'other') as LsEntry['type'],
      ...(typeof o.size === 'number' ? { size: o.size } : {}),
      ...(typeof o.mtime === 'string' ? { mtime: Date.parse(o.mtime) } : {}),
    }))
    .sort((a, b) => ((a.type === 'dir') === (b.type === 'dir') ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
}

/** Alert for the notifications: the last backup failed, or none succeeded for `days`. */
export function backupAlert(state: Pick<BackupState, 'plan' | 'runs'>, days: number, now = Date.now()): string | undefined {
  if (!state.plan || !backupActive(state.plan)) return undefined
  const backups = state.runs.filter((r) => r.kind === 'backup')
  const last = backups[0]
  if (last?.status === 'failed') return msg(m.backup_alert_failed, { message: last.message ?? '' })
  const ok = backups.find((r) => r.status !== 'failed')
  const since = ok?.endedAt
  if (since === undefined) return backups.length ? msg(m.backup_alert_never) : undefined
  const age = (now - since) / 86_400_000
  return age >= days ? msg(m.backup_alert_old, { days: Math.floor(age) }) : undefined
}

// ---------- backup target for clients (restic rest-server) ----------

export const TARGET_QUADLET = 'quadeck-rest-server.container'
export const TARGET_UNIT = 'quadeck-rest-server.service'
export const CLIENT_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/

/** What Quadeck can ask a client to do (with its next poll): back up now, send its folder list, fetch the settings. */
export type ClientAction = 'run' | 'scan' | 'sync'
export const CLIENT_ACTIONS: ClientAction[] = ['run', 'scan', 'sync']
export type ClientChangedBy = 'ui' | 'cli' | 'client'

/** Who changed a stored plan: `quadeck` (before the CLI was told apart) is the Backups page. */
export function clientChangedBy(v: unknown): ClientChangedBy | undefined {
  if (v === 'quadeck') return 'ui'
  return v === 'ui' || v === 'cli' || v === 'client' ? v : undefined
}

/** The client's agent timer polls every 10 minutes (plus up to 2 random): seen within 25 minutes is online. */
export const CLIENT_ONLINE_MS = 25 * 60_000
export const clientOnline = (c: Pick<BackupClient, 'lastSeen'>, now = Date.now()) => c.lastSeen !== undefined && now - c.lastSeen <= CLIENT_ONLINE_MS
/** The client has talked to Quadeck at least once (an older script only by fetching its settings). */
export const clientConnected = (c: Pick<BackupClient, 'lastSeen' | 'applied'>) => c.lastSeen !== undefined || c.applied !== undefined

export interface TargetConfig {
  /** Where the repositories live, one folder per client. */
  dataDir: string
  port: number
  /** Clients may add snapshots but not delete them (ransomware on a client cannot wipe its backups). */
  appendOnly: boolean
  /** How the clients reach it, e.g. http://nas.lan:8000 (shown in the instructions). */
  url: string
}

export interface BackupClient {
  name: string
  created: number
  /** Warn when the client has not backed up for this many days. */
  warnDays?: number
  /** Access removed from .htpasswd; the repository stays. */
  disabled?: boolean
  /** Newest file in the repository's snapshots/ folder: the last backup, readable without the password. */
  lastAt?: number
  snapshots?: number
  size?: number
  /** What the client backs up, carried there by the script. */
  plan?: import('./backup-client').ClientPlan
  /** Raised with every change of the plan. */
  version?: number
  /** The settings version the client last fetched (at the end of its setup, by itself before a run or when polled). */
  applied?: { version: number; at: number }
  /** The client talks to Quadeck by itself (its script is new enough): scan, settings, reports. */
  agent?: boolean
  /** Who changed the plan last: on the Backups page, with `quadeck backup client plan set`, or on the client (`quadeck-backup plan set`). */
  changed?: { by: ClientChangedBy; at: number }
  /** The client's last request to Quadeck (any, with its token): its agent timer asks every 10 minutes. */
  lastSeen?: number
  /** Requested on the Backups page, handed to the client with its next poll. */
  actions?: ClientAction[]
  /** The client's own reports of its last runs, newest first. */
  runs?: BackupRun[]
  /** When the client last sent the folders it has (`quadeck-backup scan`). */
  scannedAt?: number
}

export interface TargetState {
  config?: TargetConfig
  clients: BackupClient[]
  /** Free space where the repositories live. */
  disk?: { free: number; size: number }
}

export function parseTargetConfig(v: unknown): { config?: TargetConfig; error?: string } {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const dataDir = typeof o.dataDir === 'string' ? o.dataDir.trim().replace(/\/+$/, '') : ''
  const pp = absPathProblem(dataDir)
  if (pp) return { error: pp }
  const port = Number(o.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { error: msg(m.backup_error_port) }
  const url = typeof o.url === 'string' ? o.url.trim().replace(/\/+$/, '') : ''
  if (!/^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._~/-]*)?$/.test(url)) return { error: msg(m.backup_error_url) }
  return { config: { dataDir, port, appendOnly: o.appendOnly === true, url } }
}

/** Host for the suggested client address: the name the browser uses for Quadeck, else the server's hostname. Skips loopback and names the URL check above rejects (IPv6). */
export function targetHost(browser: string, server: string): string {
  const ok = (h: string) => /^[A-Za-z0-9.-]+$/.test(h) && h !== 'localhost' && !/^127\./.test(h)
  return [browser, server].find(ok) ?? 'server'
}

/** The Quadlet for the rest-server: one container for all clients, a folder per client. */
export function targetQuadlet(c: TargetConfig): string {
  const options = ['--private-repos', ...(c.appendOnly ? ['--append-only'] : [])].join(' ')
  return `# Backup target for clients, set up on Quadeck's Backups page
[Unit]
Description=restic rest-server (backup target for clients)

[Container]
Image=docker.io/restic/rest-server:latest
ContainerName=quadeck-rest-server
Volume=${c.dataDir}:/data:Z
Environment=OPTIONS="${options}"
PublishPort=${c.port}:8000
AutoUpdate=registry

[Service]
Restart=always

[Install]
WantedBy=multi-user.target default.target
`
}

/** restic's repository address for a client. */
export const clientRepo = (c: TargetConfig, name: string) => `rest:${c.url}/${name}/`

/** Clients that have not backed up for longer than they should. */
export function staleClients(clients: Pick<BackupClient, 'name' | 'warnDays' | 'disabled' | 'lastAt' | 'created'>[], now = Date.now()): { name: string; days: number; never: boolean }[] {
  return clients
    .filter((c) => c.warnDays && !c.disabled)
    .map((c) => ({ name: c.name, days: Math.floor((now - (c.lastAt ?? c.created)) / 86_400_000), never: c.lastAt === undefined, warn: c.warnDays! }))
    .filter((c) => c.days >= c.warn)
    .map(({ name, days, never }) => ({ name, days, never }))
}

/** Days after which a missing client backup is reported: 1–60, null for never. */
export function parseWarnDays(v: unknown): number | null {
  const n = Number(v)
  return v === null || v === undefined || v === '' || !Number.isInteger(n) || n < 1 || n > 60 ? null : n
}

export function parseClientChange(v: unknown): { warnDays?: number | null; disabled?: boolean } {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return { ...('warnDays' in o ? { warnDays: parseWarnDays(o.warnDays) } : {}), ...(typeof o.disabled === 'boolean' ? { disabled: o.disabled } : {}) }
}
