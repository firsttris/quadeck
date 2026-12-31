import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

process.env.QUADECK_DATA_DIR = mkdtempSync(join(tmpdir(), 'quadeck-leftovers-'))
process.env.QUADECK_FIXTURES = 'fixtures/demo' // the demo's pretend shell: no process is started
process.env.QUADECK_UNLOCK = 'none'

const web = await import('~/server/terminal/web')
const { privileged } = await import('~/server/privileged')
const { setSetting } = await import('~/server/settings')
const OPEN = 'terminal.open:0.0.0.0:8484'

/** Stands for the helper, which keeps running while the web app restarts. */
const helper = privileged()

async function openTerminal(session: string) {
  const { token } = await helper.unlock('tristan', '')
  const info = await helper.terminalOpen(token, { kind: 'shell' }, 80, 24, 15)
  web.remember(info, session)
  return info.id
}
const running = (id: string) =>
  helper.terminalInput(id, 'x').then(
    () => true,
    () => false,
  )

describe('terminals opened before a restart of the web app', () => {
  it('are ended by the restarted app, and only those it opened itself', async () => {
    const mine = await openTerminal('a')
    const { token } = await helper.unlock('tristan', '')
    const others = (await helper.terminalOpen(token, { kind: 'shell' }, 80, 24, 15)).id // another instance's
    vi.resetModules()
    const restarted = await import('~/server/terminal/web')
    await restarted.closeLeftovers((id) => helper.terminalClose(id))
    await vi.waitFor(async () => expect(await running(mine)).toBe(false))
    expect(await running(others)).toBe(true)
  })

  it('leaves the terminals of the running app alone', async () => {
    const id = await openTerminal('a')
    const close = vi.fn(async () => {})
    await web.closeLeftovers(close)
    expect(close).not.toHaveBeenCalledWith(id)
    web.forget(id)
  })

  it('tries again while the helper does not answer, and forgets what is gone', async () => {
    setSetting(OPEN, ['gone', 'later'])
    const { HttpError } = await import('~/server/auth')
    const close = vi.fn(async (id: string) => {
      throw id === 'gone' ? new HttpError(404, 'gone') : new Error('helper away')
    })
    await web.closeLeftovers(close)
    await web.closeLeftovers(close)
    expect(close.mock.calls.map((c) => c[0])).toEqual(['gone', 'later', 'later'])
    setSetting(OPEN, [])
  })
})

describe('a second instance on the same data folder', () => {
  it('leaves the terminals of the first one alone', async () => {
    const id = await openTerminal('a')
    vi.resetModules()
    process.env.QUADECK_PORT = '8499'
    const second = await import('~/server/terminal/web')
    const close = vi.fn(async () => {})
    await second.closeLeftovers(close)
    delete process.env.QUADECK_PORT
    expect(close).not.toHaveBeenCalled()
    web.forget(id)
  })
})

describe('the hub', () => {
  afterAll(() => {
    ;(globalThis as { __quadeckHub?: { stop(): void } }).__quadeckHub?.stop()
    vi.useRealTimers()
  })

  it('ends leftovers when it starts, and ended logins within a minute', async () => {
    vi.resetModules()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    setSetting(OPEN, ['from-before'])
    const p = (await import('~/server/privileged')).privileged()
    const close = vi.spyOn(p, 'terminalClose')
    const lock = vi.spyOn(p, 'lock')
    const sessions = await import('~/server/unlock-sessions')
    const fresh = await import('~/server/auth')
    const { hubReady } = await import('~/server/hub')
    await hubReady()
    await vi.waitFor(() => expect(close).toHaveBeenCalledWith('from-before'))
    const { session } = fresh.createSession()
    sessions.setUnlockToken(session.id, 'token-of-ended-login')
    const terminals = await import('~/server/terminal/web')
    terminals.remember({ id: 'of-ended-login' } as never, session.id) // unlock off: no token to lock
    fresh.resetPassword() // what `quadeck passwd` does, in a process of its own
    await vi.advanceTimersByTimeAsync(60_000)
    await vi.waitFor(() => expect(lock).toHaveBeenCalledWith('token-of-ended-login'))
    await vi.waitFor(() => expect(close).toHaveBeenCalledWith('of-ended-login'))
  })
})
