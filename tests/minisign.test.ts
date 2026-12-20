import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { verifyMinisign } from '~/server/minisign'
import { RELEASE_PUBLIC_KEY } from '~/shared/release-key'

// Signed with the real minisign 0.11 and a key made only for these tests (its secret half is not kept).
const dir = join(__dirname, 'fixtures/minisign')
const read = (f: string) => readFileSync(join(dir, f))
const text = (f: string) => read(f).toString('utf8')
const pub = text('test.pub')

describe('verifyMinisign', () => {
  it('accepts a signature made by minisign (prehashed, the default) and returns the trusted comment', async () => {
    expect(await verifyMinisign(read('SHA256SUMS'), text('SHA256SUMS.minisig'), pub)).toEqual({ trustedComment: 'quadeck v1.2.3 SHA256SUMS' })
  })

  it('accepts the legacy (not prehashed) signature', async () => {
    expect((await verifyMinisign(read('SUMS.legacy'), text('SUMS.legacy.minisig'), pub)).trustedComment).toBe('quadeck v1.2.3 SHA256SUMS')
  })

  it('takes the public key as a file or as its key line alone', async () => {
    const line = pub.trim().split('\n').pop()!
    await expect(verifyMinisign(read('SHA256SUMS'), text('SHA256SUMS.minisig'), line)).resolves.toBeTruthy()
  })

  it('refuses a changed file', async () => {
    const changed = Buffer.from(text('SHA256SUMS').replace('aaa', 'aab'))
    await expect(verifyMinisign(changed, text('SHA256SUMS.minisig'), pub)).rejects.toThrow(/signature/i)
  })

  it('refuses a signature of another key', async () => {
    await expect(verifyMinisign(read('SHA256SUMS'), text('SHA256SUMS.minisig'), text('other.pub'))).rejects.toThrow(/key/i)
  })

  it('refuses a changed trusted comment (it would claim another version)', async () => {
    const sig = text('SHA256SUMS.minisig').replace('quadeck v1.2.3', 'quadeck v9.9.9')
    await expect(verifyMinisign(read('SHA256SUMS'), sig, pub)).rejects.toThrow(/comment/i)
  })

  it('refuses garbage', async () => {
    await expect(verifyMinisign(read('SHA256SUMS'), 'not a signature', pub)).rejects.toThrow()
    await expect(verifyMinisign(read('SHA256SUMS'), text('SHA256SUMS.minisig'), 'RWQnope')).rejects.toThrow()
  })
})

describe('the release key', () => {
  it('is a minisign Ed25519 public key', () => {
    expect(Buffer.from(RELEASE_PUBLIC_KEY, 'base64')).toHaveLength(42)
    expect(Buffer.from(RELEASE_PUBLIC_KEY, 'base64').subarray(0, 2).toString()).toBe('Ed')
  })

  it('is the same in install.sh, so a fresh install checks with the same key', () => {
    expect(readFileSync(join(__dirname, '../install.sh'), 'utf8')).toContain(RELEASE_PUBLIC_KEY)
  })
})
