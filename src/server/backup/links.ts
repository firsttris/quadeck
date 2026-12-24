// The setup links for a client's computer and the credentials they hand out.

import { randomBytes } from 'node:crypto'
import type { ClientLink } from '~/shared/backup-client'
import type { LocalCa } from '~/shared/caddy'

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

export const linkReply = (l: { token: string; expires: number }, ca: LinkCa | undefined): ClientLink => (ca ? { ...l, ca: { sha256: ca.ca.sha256, fingerprint: ca.ca.fingerprint } } : l)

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

/** A random access password (letters and digits, easy to paste). */
export function accessPassword(len = 28) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  const bytes = randomBytes(len)
  return Array.from(bytes, (b) => abc[b % abc.length]).join('')
}
