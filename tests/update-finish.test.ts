import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type FinishIo, finishUpdate, isOwnUnit, previousBinary } from '~/server/update-finish'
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
