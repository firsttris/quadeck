// Which unlock tokens belong to which login session, the newest last. Earlier ones are kept
// although they have run out: a terminal opened with one lives on, and locking it must end that
// terminal too. Kept in memory only: after a restart of the web app one unlocks again.

const tokens = new Map<string, string[]>()

export const unlockToken = (sessionId: string) => tokens.get(sessionId)?.at(-1)

export function setUnlockToken(sessionId: string, token: string) {
  tokens.set(sessionId, [...(tokens.get(sessionId) ?? []).filter((t) => t !== token), token])
}

/** Forgets the session's tokens and returns them all: the caller locks each one. */
export function takeUnlockTokens(sessionId: string): string[] {
  const all = tokens.get(sessionId) ?? []
  tokens.delete(sessionId)
  return all
}

/** The same for every login session that expired without a logout. */
export const pruneUnlockTokens = (live: Set<string>) => [...tokens.keys()].filter((id) => !live.has(id)).flatMap(takeUnlockTokens)
