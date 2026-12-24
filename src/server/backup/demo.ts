// The demo's backups, in memory.

import { randomBytes } from 'node:crypto'
import { basename } from 'node:path'
import { m } from '~/paraglide/messages'
import {
  type BackupClient,
  type BackupPlan,
  type BackupRun,
  type BackupSizes,
  type BackupSnapshot,
  type BackupState,
  backupActive,
  CLIENT_NAME,
  type ClientAction,
  type ClientChangedBy,
  clientRepo,
  type FolderListing,
  type LsEntry,
  REPO_SECRETS,
  SNAPSHOT_ID,
  suggestBackup,
  type TargetConfig,
  type TargetState,
  targetQuadlet,
} from '~/shared/backup'
import { type AgentKind, type AgentReply, type ClientInventory, parseInventory, queueAction } from '~/shared/backup-agent'
import { type ClientPlan, clientScript, defaultClientPlan } from '~/shared/backup-client'
import { msg } from '~/shared/i18n'
import { HttpError } from '../auth'
import { agentReply, MAX_CLIENT_RUNS } from './agent'
import { type BackupBackend, OWN_DATA } from './contract'
import { dirsWithVolumes, treeDirFs } from './dirs'
import { accessPassword, type CaFor, LinkStore, linkCa, linkReply } from './links'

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
