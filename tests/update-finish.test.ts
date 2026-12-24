import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { insideQuadeck } from '~/server/update'
import { addressIn, type FinishIo, finishUpdate, isOwnUnit, previousBinary, systemIo } from '~/server/update-finish'
import { HELPER_UNIT, WEB_UNIT } from '~/unit-file'

const DEFAULT = '/usr/local/bin/quadeck'

/** A host with both units; the binary file holds its version, `broken` versions never answer. */
function host(o: { broken?: string[]; web?: string; active?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'qd-finish-'))
  const bin = join(dir, 'quadeck')
  const web = join(dir, 'quadeck.service')
  const helper = join(dir, 'quadeck-helper.service')
  writeFileSync(bin, '2.0.0')
  writeFileSync(previousBinary(bin), '1.0.0')
  writeFileSync(web, o.web ?? WEB_UNIT.replaceAll(DEFAULT, bin))
  writeFileSync(helper, HELPER_UNIT.replaceAll(DEFAULT, bin))
  const log: string[] = []
  const calls: string[] = []
  let running = '1.0.0'
  const io: FinishIo = {
    unitDir: dir,
    log: (l) => log.push(l),
    sleep: async () => {},
    async run(argv) {
      calls.push(argv.slice(0, 2).join(' '))
      if (argv[1] === 'print-unit') return { code: 0, stdout: argv[2] === 'web' ? WEB_UNIT.replace('RestartSec=3', 'RestartSec=5') : HELPER_UNIT, stderr: '' }
      if (argv[1] === 'restart') running = readFileSync(bin, 'utf8')
      return { code: argv[1] === 'is-active' && o.active === false ? 3 : 0, stdout: '', stderr: '' }
    },
    health: async () => (o.broken?.includes(running) ? undefined : { version: running }),
  }
  return { bin, web, io, log, calls }
}

describe('finishUpdate', () => {
  it('renews the unit files and restarts', async () => {
    const h = host()
    expect(await finishUpdate(h.bin, '2.0.0', h.io)).toBe(true)
    expect(readFileSync(h.web, 'utf8')).toContain('RestartSec=5')
    expect(readFileSync(h.web, 'utf8')).toContain(`ExecStart=${h.bin} serve`)
    expect(existsSync(`${h.web}.previous`)).toBe(false)
    expect(h.calls.indexOf('systemctl daemon-reload')).toBeLessThan(h.calls.indexOf('systemctl restart'))
  })

  it('goes back to the previous binary and units when the new version does not answer', async () => {
    const h = host({ broken: ['2.0.0'] })
    expect(await finishUpdate(h.bin, '2.0.0', h.io)).toBe(false)
    expect(readFileSync(h.bin, 'utf8')).toBe('1.0.0')
    expect(readFileSync(h.web, 'utf8')).toContain('RestartSec=3')
    expect(h.log.at(-1)).toMatch(/previous version is running again/)
  })

  it('leaves a unit file edited by hand alone and says so', async () => {
    const mine = `${WEB_UNIT}# mine\n`
    const h = host({ web: mine })
    expect(await finishUpdate(h.bin, '2.0.0', h.io)).toBe(true)
    expect(readFileSync(h.web, 'utf8')).toBe(mine)
    expect(h.log.join()).toMatch(/changed by hand/)
  })

  it('asks the running service for its address, wherever it was set', async () => {
    const h = host()
    const proc = mkdtempSync(join(tmpdir(), 'qd-proc-'))
    mkdirSync(join(proc, '4711'))
    const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => Response.json({ version: '2.0.0' }) })
    writeFileSync(join(proc, '4711/environ'), `PATH=/bin\0QUADECK_PORT=${server.port}\0QUADECK_HOST=0.0.0.0\0`)
    const io: FinishIo = {
      ...systemIo(
        (l) => h.log.push(l),
        async (argv) => (argv.includes('MainPID') ? { code: 0, stdout: '4711\n', stderr: '' } : h.io.run(argv)),
        proc,
      ),
      sleep: async () => {},
      unitDir: h.io.unitDir,
    }
    expect(await finishUpdate(h.bin, '2.0.0', io)).toBe(true)
    expect(readFileSync(h.bin, 'utf8')).toBe('2.0.0')
    server.stop(true)
    expect(await io.health()).toBeUndefined()
    expect(addressIn('QUADECK_HOST=fd00::1\0')).toBe('http://[fd00::1]:8484')
  })

  it('without an answer before the update, the service staying up is what counts', async () => {
    const show = (state: () => string, h: ReturnType<typeof host>): FinishIo => ({
      ...h.io,
      health: async () => undefined,
      run: async (argv, o) => (argv[1] === 'show' ? { code: 0, stdout: state(), stderr: '' } : h.io.run(argv, o)),
    })
    const good = host()
    expect(
      await finishUpdate(
        good.bin,
        '2.0.0',
        show(() => 'ActiveState=active\nNRestarts=0\nMainPID=7\n', good),
      ),
    ).toBe(true)
    const bad = host()
    let n = 0
    expect(
      await finishUpdate(
        bad.bin,
        '2.0.0',
        show(() => `ActiveState=active\nNRestarts=${n++}\nMainPID=7\n`, bad),
      ),
    ).toBe(false)
    expect(readFileSync(bad.bin, 'utf8')).toBe('1.0.0')
  })

  it('unit files stay readable for everyone, whatever the umask', async () => {
    const h = host()
    const old = process.umask(0o077)
    await finishUpdate(h.bin, '2.0.0', h.io)
    process.umask(old)
    expect(statSync(h.web).mode & 0o777).toBe(0o644)
  })

  it('does not start a service that is stopped', async () => {
    const h = host({ active: false })
    expect(await finishUpdate(h.bin, '2.0.0', h.io)).toBe(true)
    expect(h.calls).not.toContain('systemctl restart')
  })
})

it('knows its own units with another binary path', () => {
  expect(isOwnUnit(WEB_UNIT.replaceAll(DEFAULT, '/opt/q/quadeck'), '/opt/q/quadeck')).toBe(true)
  expect(isOwnUnit(`${HELPER_UNIT}\n`, DEFAULT)).toBe(false)
})

it('notices when it runs inside one of the services it restarts', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'qd-cg-')), 'cgroup')
  const inside = (s: string) => {
    writeFileSync(file, `0::${s}\n`)
    return insideQuadeck(file)
  }
  expect(inside('/system.slice/quadeck-helper.service')).toBe(true)
  expect(inside('/user.slice/user-1000.slice/session-3.scope')).toBe(false)
  expect(inside('/system.slice/quadeck-restart-x.service')).toBe(false)
})
