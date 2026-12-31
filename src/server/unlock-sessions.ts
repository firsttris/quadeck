// Which unlock tokens belong to which login session, the newest last. Earlier ones are kept
// although they have run out: a terminal opened with one lives on, and locking it must end that
// terminal too. Kept in memory only: after a restart of the web app one unlocks again.

const tokens = new Map<string, string[]>()

export const unlockToken = (sessionId: string) => tokens.get(sessionId)?.at(-1)

export function setUnlockToken(sessionId: string, token: string) {
  tokens.set(sessionId, [...(tokens.get(sessionId) ?? []).filter((t) => t !== token), token])
}

/**
 * Locks every token of a login session, also when one of them fails. Only a locked token is
 * forgotten, so that another try reaches the rest. Throws the first failure.
 */
export async function lockUnlockTokens(sessionId: string, lock: (token: string) => Promise<unknown>) {
  const results = await Promise.allSettled(
    (tokens.get(sessionId) ?? []).map(async (token) => {
      await lock(token)
      const rest = tokens.get(sessionId)?.filter((t) => t !== token) ?? []
      if (rest.length) tokens.set(sessionId, rest)
      else tokens.delete(sessionId)
    }),
  )
  const failed = results.find((r) => r.status === 'rejected')
  if (failed) throw failed.reason
}

/** The same for every login session that expired or was ended without reaching the helper. */
export const pruneUnlockTokens = (live: Set<string>, lock: (token: string) => Promise<unknown>) =>
  Promise.allSettled([...tokens.keys()].filter((id) => !live.has(id)).map((id) => lockUnlockTokens(id, lock)))
