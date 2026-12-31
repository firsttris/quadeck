// The web app's side of the terminal: the opt-in settings, which login session owns which
// terminal (only its owner can read, type or close), and "home network only".

import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import { DEFAULT_TERMINAL, isLocalAddress, parseTerminalSettings, type TerminalInfo, type TerminalSettings } from '~/shared/terminal'
import { clientKey, HttpError } from '../auth'
import { config } from '../config'
import { getSetting, setSetting } from '../settings'

const KEY = 'terminal.settings'
/**
 * The ids of the terminals this app has open, stored so that a restart can end them. Per listen
 * address: a second instance on the same data folder has a list of its own.
 */
const openKey = () => `terminal.open:${config().host}:${config().port}`
const owners = new Map<string, { session: string; info: TerminalInfo }>()

export function terminalSettings(): TerminalSettings {
  const v = getSetting<TerminalSettings>(KEY)
  return v ? parseTerminalSettings(v) : DEFAULT_TERMINAL
}
export function setTerminalSettings(v: unknown): TerminalSettings {
  const s = parseTerminalSettings(v)
  setSetting(KEY, s)
  return s
}

/** Switched on, and (if set) the browser is in the home network. */
export function assertTerminalAllowed(request: Request) {
  const s = terminalSettings()
  if (!s.enabled) throw new HttpError(403, msg(m.terminal_error_off))
  if (s.localOnly && !isLocalAddress(clientKey(request))) throw new HttpError(403, msg(m.terminal_error_notLocal))
}

const stored = () => getSetting<string[]>(openKey()) ?? []

export function remember(info: TerminalInfo, session: string) {
  owners.set(info.id, { session, info })
  setSetting(openKey(), [...stored(), info.id])
}

/** The terminal, if this login session opened it. */
export function owned(id: unknown, session: string): string {
  if (typeof id !== 'string' || owners.get(id)?.session !== session) throw new HttpError(404, msg(m.terminal_error_gone))
  return id
}

export function forget(id: string) {
  owners.delete(id)
  const open = stored()
  if (open.includes(id))
    setSetting(
      openKey(),
      open.filter((o) => o !== id),
    )
}

/** Gone by the helper's word; any other failure (the helper away) says nothing about the terminal. */
export const isGone = (e: unknown) => (e as { status?: number }).status === 404

/** Ends a terminal. One that cannot be closed now loses its owner, so that closeLeftovers retries. */
export async function end(id: string, close: (id: string) => Promise<void>) {
  try {
    await close(id)
  } catch (e) {
    if (!isGone(e)) return void owners.delete(id)
  }
  forget(id)
}

/**
 * Ends the terminals nobody can reach any more: opened before a restart, or by a login that is
 * gone. Only ids this app stored itself. One that cannot be closed now stays for the next call.
 */
export async function closeLeftovers(close: (id: string) => Promise<void>) {
  for (const id of stored()) if (!owners.has(id)) await end(id, close)
}
export const ownedBy = (session: string) => [...owners.values()].filter((o) => o.session === session).map((o) => o.info)
export const allTerminals = () => [...owners.keys()]
/** Drops the owner of terminals whose login session is gone; closeLeftovers then ends them. */
export const pruneTerminals = (live: Set<string>) => {
  for (const [id, o] of [...owners]) if (!live.has(o.session)) owners.delete(id)
}
