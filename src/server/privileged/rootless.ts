// The rootless Podman of the users named in QUADECK_ROOTLESS_USERS, reached by root over the socket
// each of them has switched on (systemctl --user enable --now podman.socket).

import { lstatSync } from 'node:fs'
import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import { HttpError } from '../auth'
import { config } from '../config'
import { run } from '../exec'

const uids = new Map<string, number>()

async function uidOf(user: string): Promise<number | undefined> {
  const known = uids.get(user)
  if (known !== undefined) return known
  const r = await run(['id', '-u', '--', user])
  const uid = Number(r.stdout.trim())
  if (r.code !== 0 || !r.stdout.trim() || !Number.isInteger(uid)) return undefined
  uids.set(user, uid)
  return uid
}

/**
 * The user's Podman socket. The user owns the directory it is in, so it has to be a socket of
 * their own: not a link that leads root to another one.
 */
export async function rootlessSocket(user: string, opts: { users?: string[]; runDir?: string; uid?: (user: string) => Promise<number | undefined> } = {}): Promise<string> {
  if (!(opts.users ?? config().rootlessUsers).includes(user)) throw new HttpError(403, msg(m.helper_error_rootlessUser, { user }))
  const uid = await (opts.uid ?? uidOf)(user)
  const dir = `${opts.runDir ?? '/run/user'}/${uid}/podman`
  const socket = `${dir}/podman.sock`
  try {
    const [d, s] = [lstatSync(dir), lstatSync(socket)]
    if (uid !== undefined && d.isDirectory() && d.uid === uid && s.isSocket() && s.uid === uid) return socket
  } catch {
    // not there: the same answer
  }
  throw new HttpError(503, msg(m.helper_error_podmanSocketMissing, { socket }))
}
