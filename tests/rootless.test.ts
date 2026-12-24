import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asRootless } from '~/server/collectors/podman'
import { parseUsers } from '~/server/config'
import { LiveSource } from '~/server/hub-source'
import type { Privileged } from '~/server/privileged/actions'
import { rootlessSocket } from '~/server/privileged/rootless'
import type { Container } from '~/shared/types'

const me = process.getuid!()
let runDir: string
let server: ReturnType<typeof Bun.serve>

beforeAll(() => {
  runDir = mkdtempSync(join(tmpdir(), 'qd-run-'))
  mkdirSync(join(runDir, String(me), 'podman'), { recursive: true })
  server = Bun.serve({ unix: join(runDir, String(me), 'podman/podman.sock'), fetch: () => Response.json({ Version: '5.0' }) } as never)
})
afterAll(() => {
  server.stop(true)
  rmSync(runDir, { recursive: true, force: true })
})

describe('rootless Podman', () => {
  it('takes only names an account can have, and never root', () => {
    expect(parseUsers('tristan, anna  tristan')).toEqual(['tristan', 'anna'])
    expect(parseUsers('root,-x,../etc,a@b,ok_1')).toEqual(['ok_1'])
    expect(parseUsers(undefined)).toEqual([])
  })

  it('opens the socket of a named user, and only a real one of their own', async () => {
    const opts = { users: ['tristan'], runDir, uid: async () => me }
    const socket = await rootlessSocket('tristan', opts)
    expect(await (await fetch('http://podman/version', { unix: socket } as RequestInit)).json()).toEqual({ Version: '5.0' })
    await expect(rootlessSocket('anna', opts)).rejects.toMatchObject({ status: 403 })
    await expect(rootlessSocket('tristan', { ...opts, uid: async () => undefined })).rejects.toMatchObject({ status: 503 })
    // a link to another socket, a plain file, and a socket of someone else
    const at = (uid: number) => join(runDir, String(uid), 'podman')
    mkdirSync(at(70001), { recursive: true })
    symlinkSync(socket, join(at(70001), 'podman.sock'))
    await expect(rootlessSocket('tristan', { ...opts, uid: async () => 70001 })).rejects.toMatchObject({ status: 503 })
    mkdirSync(at(70002), { recursive: true })
    writeFileSync(join(at(70002), 'podman.sock'), '')
    await expect(rootlessSocket('tristan', { ...opts, uid: async () => 70002 })).rejects.toMatchObject({ status: 503 })
  })

  it('keeps a user’s container apart from one of the system with the same name', () => {
    const c = { id: 'a'.repeat(64), name: 'web', aliases: ['web.dns'], ips: ['10.88.0.2'], unit: 'web.service', ports: [{ hostPort: 8080 }] } as unknown as Container
    expect(asRootless(c, 'tristan')).toMatchObject({ name: 'web@tristan', aliases: [], ips: [], rootless: { user: 'tristan', unit: 'web.service' }, ports: [{ hostPort: 8080 }] })
    expect(asRootless(c, 'tristan').unit).toBeUndefined()
  })

  it('lists both, and the system’s alone when a user’s Podman does not answer', async () => {
    process.env.QUADECK_ROOTLESS_USERS = 'tristan,anna'
    const row = (id: string, name: string) => ({ Id: id.repeat(64), Names: [name], Image: 'i', State: 'exited', Status: 'Exited (0)' })
    const acted: unknown[] = []
    let down = false
    const priv = {
      kind: 'helper',
      podmanGet: async (path: string, user?: string) => {
        if (user === 'anna' || (user && down)) throw new Error('no socket')
        return path.includes('stats') ? { Stats: [] } : [row(user ? 'b' : 'a', 'web')]
      },
      podmanContainer: async (...a: unknown[]) => void acted.push(a),
    } as unknown as Privileged
    const source = new LiveSource(priv)
    const list = await source.containers()
    expect(list.map((c) => c.name)).toEqual(['web', 'web@tristan'])
    await source.containerAction('t', 'start', list[1]!)
    expect(acted).toEqual([['t', 'b'.repeat(64), 'start', { user: 'tristan' }]])
    // a user who stops answering keeps the last list for now: no false all-clear
    down = true
    expect((await source.containers()).map((c) => c.name)).toEqual(['web', 'web@tristan'])
    delete process.env.QUADECK_ROOTLESS_USERS
  })
})
