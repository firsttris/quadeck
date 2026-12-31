import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

process.env.QUADECK_DATA_DIR = mkdtempSync(join(tmpdir(), 'quadeck-unlock-'))
process.env.QUADECK_FIXTURES = 'fixtures/demo' // the demo's pretend shell: no process is started
process.env.QUADECK_UNLOCK = 'quadeck'
process.env.QUADECK_UNLOCK_MINUTES = '0.02' // an unlock runs out after 1.2 s

const auth = await import('~/server/auth')
const { closeLeftovers, pruneTerminals, setTerminalSettings } = await import('~/server/terminal/web')
const { HttpError } = auth
const streamRoute = (await import('~/routes/api/terminal/stream')).Route
const { privileged } = await import('~/server/privileged')
const { pruneUnlockTokens } = await import('~/server/unlock-sessions')
const unlockRoute = (await import('~/routes/api/unlock')).Route
const terminalRoute = (await import('~/routes/api/terminal/index')).Route
const logoutRoute = (await import('~/routes/api/auth/logout')).Route

const PASSWORD = 'correct horse battery'
type Handler = (ctx: { request: Request }) => Promise<Response>

function login() {
  const { token, session } = auth.createSession()
  const call = async (route: { options: unknown }, method: 'POST' | 'DELETE', body?: unknown, expected = 200) => {
    const handler = (route.options as { server: { handlers: Record<string, Handler> } }).server.handlers[method]!
    const headers = { cookie: `${auth.SESSION_COOKIE}=${token}`, 'x-csrf-token': session.csrf, 'content-type': 'application/json' }
    const res = await handler({ request: new Request('http://nas:8484/api', { method, headers, body: body ? JSON.stringify(body) : undefined }) })
    expect(res.status).toBe(expected)
    return res.json()
  }
  return { session, call, headers: { cookie: `${auth.SESSION_COOKIE}=${token}` } }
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
    await pruneUnlockTokens(new Set(), (token) => privileged().lock(token))
    await gone(t.id)
  })

  /** The helper does not answer the first lock. */
  const failOnce = () => vi.spyOn(privileged(), 'lock').mockRejectedValueOnce(new Error('helper away'))

  it('after a failed Lock, which reports it, a second one still locks everything', async () => {
    const t = await terminalOfAnEarlierUnlock()
    const spy = failOnce()
    await t.call(unlockRoute, 'DELETE', undefined, 500)
    // the other token was still tried
    expect(spy).toHaveBeenCalledTimes(2)
    await t.call(unlockRoute, 'DELETE')
    await gone(t.id)
    expect(spy).toHaveBeenCalledTimes(3)
    spy.mockRestore()
  })

  it.each(['logout', 'ended session'])('%s tries every token although one lock fails', async (how) => {
    const t = await terminalOfAnEarlierUnlock()
    const spy = failOnce()
    if (how === 'logout') await t.call(logoutRoute, 'POST')
    else auth.endSession(t.session.id)
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2))
    // the one that failed is still known: the hourly clean-up locks it
    await pruneUnlockTokens(new Set(), (token) => privileged().lock(token))
    await gone(t.id)
    spy.mockRestore()
  })
})

describe('a terminal the helper could not be reached for stays known', () => {
  beforeAll(() => {
    setTerminalSettings({ enabled: true, localOnly: false, idleMinutes: 15 })
  })

  async function open() {
    const me = login()
    await me.call(unlockRoute, 'POST', { password: PASSWORD })
    const { id } = (await me.call(terminalRoute, 'POST', { action: 'open', target: { kind: 'shell' } })) as { id: string }
    return { ...me, id }
  }
  const away = () => new HttpError(503, 'helper away')
  /** The login is gone, and the app's clean-up runs: as after the minute. */
  const cleanUp = async () => {
    pruneTerminals(new Set())
    await closeLeftovers((id) => privileged().terminalClose(id))
  }

  it('after a failed stream', async () => {
    const t = await open()
    const spy = vi.spyOn(privileged(), 'terminalStream').mockRejectedValueOnce(away())
    const handler = (streamRoute.options as unknown as { server: { handlers: Record<string, Handler> } }).server.handlers.GET!
    const res = await handler({ request: new Request(`http://nas:8484/api/terminal/stream?id=${t.id}`, { headers: t.headers }) })
    expect(res.status).toBe(503)
    spy.mockRestore()
    await cleanUp()
    await gone(t.id)
  })

  it.each([
    ['×', 'close'],
    ['switching the terminal off', 'settings'],
  ])('after a failed close by %s', async (_how, action) => {
    const t = await open()
    const spy = vi.spyOn(privileged(), 'terminalClose').mockRejectedValue(away())
    await t.call(terminalRoute, 'POST', action === 'close' ? { action, id: t.id } : { action, enabled: false })
    spy.mockRestore()
    // no login has to end: the next clean-up retries
    await closeLeftovers((id) => privileged().terminalClose(id))
    await gone(t.id)
    setTerminalSettings({ enabled: true, localOnly: false, idleMinutes: 15 })
  })
})
