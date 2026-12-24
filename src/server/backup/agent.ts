import type { BackupClient } from '~/shared/backup'
import { type AgentKind, type AgentReply, type ClientInventory, clientSettings, parseClientReport, parseInventory, pollText } from '~/shared/backup-agent'
import { type ClientPlan, defaultClientPlan, parseClientPlan } from '~/shared/backup-client'
import { HttpError } from '../auth'

export const MAX_CLIENT_RUNS = 10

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
