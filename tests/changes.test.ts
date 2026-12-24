import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ChangeLog, LOGGED, logged, NOT_LOGGED } from '~/server/privileged/changes'
import { Gate } from '~/server/privileged/gate'
import { ACTIONS } from '~/shared/changes'

const file = () => join(mkdtempSync(join(tmpdir(), 'qd-changes-')), 'changes.jsonl')

class Fake {
  constructor(readonly changeLog: ChangeLog) {}
  gate = new Gate('quadeck', 5, { verifyQuadeck: async (pw) => pw === 'right' })
  async unlock(user: string, password: string) {
    return this.gate.unlock(user, password)
  }
  async unit(token: string | undefined, _action: string, name: string) {
    this.gate.check(token)
    if (name === 'broken.service') throw new Error('exit 1')
  }
  async applyUser(token: string | undefined, _change: unknown) {
    this.gate.check(token)
  }
  async info() {
    return 1
  }
}

describe('log of changes', () => {
  it('covers every method behind the unlock gate, and has a label for each', () => {
    const source = readFileSync('src/server/privileged/local.ts', 'utf8')
    const guarded = [...source.matchAll(/^ {2}(?:async )?(\w+)\([^\n]*\{\n((?: {4}[^\n]*\n|\n)*)/gm)].filter(([, , body]) => body!.includes('this.gate.check(token)')).map(([, name]) => name!)
    expect(guarded.length).toBeGreaterThan(50)
    expect([...Object.keys(LOGGED), ...NOT_LOGGED].sort()).toEqual(guarded.sort())
    const labelled = new Set(Object.keys(ACTIONS).map((a) => a.split('.')[0]))
    expect(Object.keys(LOGGED).filter((name) => !labelled.has(name))).toEqual([])
  })

  it('notes who did what and how it ended, but no secrets', async () => {
    const log = new ChangeLog(file())
    const p = logged(new Fake(log))
    await expect(p.unit(undefined, 'stop', 'a.service')).rejects.toThrow() // locked: nothing was tried
    await expect(p.unlock('eve', 'wrong')).rejects.toThrow()
    const { token } = await p.unlock('root', 'right')
    await p.unit(token, 'restart', 'jellyfin.service')
    await expect(p.unit(token, 'start', 'broken.service')).rejects.toThrow('exit 1')
    await p.applyUser(token, { kind: 'password', name: 'kim', password: 'geheim-123' })
    await p.info()
    expect(log.list().map(({ at: _, user: __, ...e }) => e)).toEqual([
      { action: 'applyUser.password', target: 'kim' },
      { action: 'unit.start', target: 'broken.service', error: 'exit 1' },
      { action: 'unit.restart', target: 'jellyfin.service' },
      { action: 'unlock' },
      { action: 'unlock', error: expect.any(String) },
    ])
    expect(log.list().at(-1)!.user).toBe('eve')
    expect(readFileSync(log.file, 'utf8')).not.toMatch(/geheim|wrong|right/)
    expect(statSync(log.file).mode & 0o777).toBe(0o600)
  })

  it('does not fill up with refused attempts, and drops the older half when it is large', async () => {
    const log = new ChangeLog(file())
    const p = logged(new Fake(log))
    for (let i = 0; i < 20; i++) await p.unlock('eve', 'wrong').catch(() => {})
    expect(log.list()).toHaveLength(5)
    for (let i = 0; i < 60; i++) log.add({ at: i, user: 'root', action: 'x', target: 'y'.repeat(40_000) })
    expect(statSync(log.file).size).toBeLessThan(2_100_000)
    expect(log.list()[0]!.at).toBe(59)
  })
})
