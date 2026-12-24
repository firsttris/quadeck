// Backups of other computers: their accounts on the rest-server, plans, links and reports.

import { createHash, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { m } from '~/paraglide/messages'
import {
  type BackupClient,
  type BackupPlan,
  CLIENT_NAME,
  type ClientAction,
  type ClientChangedBy,
  clientChangedBy,
  clientRepo,
  type TargetConfig,
  type TargetState,
  targetQuadlet,
} from '~/shared/backup'
import { AGENT_TOKEN, type AgentKind, type AgentReply, type ClientInventory, queueAction } from '~/shared/backup-agent'
import { type ClientPlan, clientScript } from '~/shared/backup-client'
import { msg } from '~/shared/i18n'
import { HttpError } from '../auth'
import type { ExecResult } from '../exec'
import { agentReply } from './agent'
import { readJson, writePrivate } from './files'
import { accessPassword, type CaFor, LinkStore, linkCa, linkReply } from './links'

export type Exec = (argv: string[], opts?: { timeoutMs?: number; env?: Record<string, string> }) => Promise<ExecResult>
const sha256 = (s: string) => createHash('sha256').update(s).digest()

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

/** The backup target: Quadeck's rest-server for the other computers, and what it knows about them (target.json). */
export abstract class BackupTarget {
  constructor(
    readonly dir: string,
    protected exec: Exec,
  ) {}

  /** The server's own backup plan: its repository and the target must not share a folder. */
  abstract plan(): BackupPlan | undefined

  protected file = (name: string) => join(this.dir, name)

  protected ensureDir() {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    chmodSync(this.dir, 0o700)
  }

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
}
