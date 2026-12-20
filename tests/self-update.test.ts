import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseJobSpec } from '~/server/packages/job'
import { checkSignedSums, expectedSum, ReleaseChecker, selfUpdateBlocked } from '~/server/update'

describe('selfUpdateBlocked', () => {
  it('allows the binary install.sh puts in /usr/local/bin (or another directory of your own)', () => {
    expect(selfUpdateBlocked('/usr/local/bin/quadeck', {})).toBeUndefined()
    expect(selfUpdateBlocked('/opt/quadeck/quadeck', {})).toBeUndefined()
  })

  it('refuses in development, where Quadeck runs under bun', () => {
    expect(selfUpdateBlocked('/root/.bun/bin/bun', {})).toBe('dev')
    expect(selfUpdateBlocked('/usr/bin/bun-debug', {})).toBe('dev')
  })

  it('refuses a binary in the package manager directories: the package updates it', () => {
    expect(selfUpdateBlocked('/usr/bin/quadeck', {})).toBe('package')
    expect(selfUpdateBlocked('/bin/quadeck', {})).toBe('package')
    expect(selfUpdateBlocked('/usr/sbin/quadeck', {})).toBe('package')
  })

  it('can be switched off (a container image is updated as a whole)', () => {
    expect(selfUpdateBlocked('/usr/local/bin/quadeck', { QUADECK_SELF_UPDATE: 'off' })).toBe('off')
  })
})

describe('expectedSum', () => {
  const sums = ['aaa  quadeck-linux-arm64', 'bbb *quadeck-linux-x64-baseline', 'ccc  quadeck-linux-x64-baseline.sig', ''].join('\n')
  it('finds the line of exactly this file, in text or binary mode', () => {
    expect(expectedSum(sums, 'quadeck-linux-arm64')).toBe('aaa')
    expect(expectedSum(sums, 'quadeck-linux-x64-baseline')).toBe('bbb')
  })
  it('is undefined for a file that is not listed', () => {
    expect(expectedSum(sums, 'quadeck-linux-x64-musl')).toBeUndefined()
  })
})

describe('ReleaseChecker', () => {
  const latest = (version: string) => async () => ({ version, url: `https://github.com/firsttris/quadeck/releases/tag/v${version}` })

  it('reports a newer release with its link', async () => {
    const r = await new ReleaseChecker('0.6.6', latest('0.7.0'), () => undefined).report(false)
    expect(r).toMatchObject({ current: '0.6.6', latest: '0.7.0', available: true, url: 'https://github.com/firsttris/quadeck/releases/tag/v0.7.0' })
    expect(r.blocked).toBeUndefined()
  })

  it('an equal or older release is no update', async () => {
    expect((await new ReleaseChecker('0.6.6', latest('0.6.6'), () => undefined).report(false)).available).toBe(false)
    expect((await new ReleaseChecker('0.6.6', latest('0.6.5'), () => undefined).report(false)).available).toBe(false)
  })

  it('asks GitHub at most once an hour, and on "check now" at most every 30 seconds', async () => {
    let calls = 0
    let now = 1_000_000
    const c = new ReleaseChecker(
      '0.6.6',
      async () => {
        calls++
        return { version: '0.7.0', url: '' }
      },
      () => undefined,
      () => now,
    )
    await c.report(false)
    await c.report(false)
    await c.report(true)
    expect(calls).toBe(1)
    now += 31_000
    await c.report(true)
    expect(calls).toBe(2)
    now += 59 * 60_000
    await c.report(false)
    expect(calls).toBe(2)
    now += 2 * 60_000
    await c.report(false)
    expect(calls).toBe(3)
  })

  it('keeps the error of a failed check and still says which version runs', async () => {
    const r = await new ReleaseChecker(
      '0.6.6',
      async () => {
        throw new Error('GitHub: HTTP 403')
      },
      () => undefined,
    ).report(false)
    expect(r).toMatchObject({ current: '0.6.6', available: false, error: 'GitHub: HTTP 403' })
  })

  it('says why the update cannot run from the app', async () => {
    const r = await new ReleaseChecker('0.6.6', latest('0.7.0'), () => 'package').report(false)
    expect(r).toMatchObject({ available: true, blocked: 'package' })
  })

  it('after an installed update the new version is the current one', async () => {
    const c = new ReleaseChecker('0.6.6', latest('0.7.0'), () => undefined)
    await c.report(false)
    c.installed('0.7.0')
    expect(await c.report(false)).toMatchObject({ current: '0.7.0', available: false })
  })
})

describe('self-update job spec', () => {
  it('takes the exact version to install', () => {
    expect(parseJobSpec({ kind: 'self-update', version: '0.7.0' })).toEqual({ kind: 'self-update', version: '0.7.0' })
  })
  it('refuses anything that is not a plain version (it ends up in a download URL)', () => {
    for (const version of [undefined, '', 'latest', '0.7', '../0.7.0', '0.7.0/../x', 'v0.7.0', '1.2.3-rc1']) expect(() => parseJobSpec({ kind: 'self-update', version })).toThrow()
  })
})

describe('checkSignedSums', () => {
  const dir = join(__dirname, 'fixtures/minisign')
  const sums = readFileSync(join(dir, 'SHA256SUMS'))
  const sig = readFileSync(join(dir, 'SHA256SUMS.minisig'), 'utf8')
  const pub = readFileSync(join(dir, 'test.pub'), 'utf8')

  it('gives the checksums once the signature holds and names this version', async () => {
    expect(await checkSignedSums(sums, sig, '1.2.3', pub)).toContain('quadeck-linux-arm64')
  })

  it('refuses a correctly signed list of another version (an old release served as a new one)', async () => {
    await expect(checkSignedSums(sums, sig, '1.2.4', pub)).rejects.toThrow(/1\.2\.4/)
    await expect(checkSignedSums(sums, sig, '1.2.30', pub)).rejects.toThrow()
  })

  it('refuses a release without a signature', async () => {
    await expect(checkSignedSums(sums, undefined, '1.2.3', pub)).rejects.toThrow(/signature/i)
  })
})
