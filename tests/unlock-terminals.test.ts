import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

process.env.QUADECK_DATA_DIR = mkdtempSync(join(tmpdir(), 'quadeck-unlock-'))
process.env.QUADECK_FIXTURES = 'fixtures/demo' // the demo's pretend shell: no process is started
process.env.QUADECK_UNLOCK = 'quadeck'
process.env.QUADECK_UNLOCK_MINUTES = '0.02' // an unlock runs out after 1.2 s

const auth = await import('~/server/auth')
const { setTerminalSettings } = await import('~/server/terminal/web')
const { privileged } = await import('~/server/privileged')
const { pruneUnlockTokens } = await import('~/server/unlock-sessions')
const unlockRoute = (await import('~/routes/api/unlock')).Route
const terminalRoute = (await import('~/routes/api/terminal/index')).Route
const logoutRoute = (await import('~/routes/api/auth/logout')).Route

const PASSWORD = 'correct horse battery'
type Handler = (ctx: { request: Request }) => Promise<Response>

function login() {
  const { token, session } = auth.createSession()
  const call = async (route: { options: unknown }, method: 'POST' | 'DELETE', body?: unknown) => {
    const handler = (route.options as { server: { handlers: Record<string, Handler> } }).server.handlers[method]!
    const headers = { cookie: `${auth.SESSION_COOKIE}=${token}`, 'x-csrf-token': session.csrf, 'content-type': 'application/json' }
    const res = await handler({ request: new Request('http://nas:8484/api', { method, headers, body: body ? JSON.stringify(body) : undefined }) })
    expect(res.status).toBe(200)
    return res.json()
  }
  return { session, call }
}

/** A terminal opened under an unlock that has run out meanwhile, and a second unlock after it. */
async function terminalOfAnEarlierUnlock() {
  const me = login()
  await me.call(unlockRoute, 'POST', { password: PASSWORD })
  const { id } = (await me.call(terminalRoute, 'POST', { action: 'open', target: { kind: 'shell' } })) as { id: string }
  await new Promise((r) => setTimeout(r, 1300))
  // running out alone ends nothing
  await expect(privileged().terminalInput(id, 'x')).resolves.toBeUndefined()
  await me.call(unlockRoute, 'POST', { password: PASSWORD })
  return { ...me, id }
}

const gone = (id: string) => vi.waitFor(() => expect(privileged().terminalInput(id, 'x')).rejects.toMatchObject({ status: 404 }))

describe('terminals of an earlier unlock end with the later one', () => {
  beforeAll(async () => {
    await auth.setPassword(PASSWORD)
    setTerminalSettings({ enabled: true, localOnly: false, idleMinutes: 15 })
  })

  it('on Lock', async () => {
    const t = await terminalOfAnEarlierUnlock()
    await t.call(unlockRoute, 'DELETE')
    await gone(t.id)
  })

  it('on logout', async () => {
    const t = await terminalOfAnEarlierUnlock()
    await t.call(logoutRoute, 'POST')
    await gone(t.id)
  })

  it('when the login session is ended', async () => {
    const t = await terminalOfAnEarlierUnlock()
    auth.endSession(t.session.id)
    await gone(t.id)
  })

  it('when the login session has expired', async () => {
    const t = await terminalOfAnEarlierUnlock()
    for (const token of pruneUnlockTokens(new Set())) await privileged().lock(token)
    await gone(t.id)
  })
})
