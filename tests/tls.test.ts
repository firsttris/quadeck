import { X509Certificate } from 'node:crypto'
import { mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { selfSigned, tlsFiles } from '~/server/tls'

it('makes a certificate for the host, once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qd-tls-'))
  const a = await tlsFiles(dir)
  expect(await tlsFiles(dir)).toEqual(a)
  expect(new X509Certificate(a.cert).fingerprint256).toBe(a.fingerprint)
  expect(statSync(join(dir, 'tls/key.pem')).mode & 0o777).toBe(0o600)
})

it('names the host and its addresses', async () => {
  const c = new X509Certificate((await selfSigned('nas-01', ['192.168.1.20'])).cert)
  expect(c.subjectAltName).toBe('DNS:nas-01, DNS:nas-01.local, DNS:localhost, IP Address:192.168.1.20')
  expect(c.ca).toBe(false)
})

it('serves over it', async () => {
  const { cert, key } = await selfSigned()
  const s = Bun.serve({ port: 0, tls: { cert, key }, fetch: () => new Response('ok') })
  try {
    expect(await (await fetch(`https://localhost:${s.port}/`, { tls: { ca: cert } } as RequestInit)).text()).toBe('ok')
  } finally {
    s.stop(true)
  }
})
