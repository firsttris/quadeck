// HTTPS out of the box: a second port with a certificate Quadeck makes for itself, so passwords do
// not cross the network in the clear before a reverse proxy is set up. Browsers warn about it once,
// because nobody vouches for it; own certificate files can take its place.

import 'reflect-metadata' // @peculiar/x509 needs it before it is evaluated, hence the import() below
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { hostname, networkInterfaces } from 'node:os'
import { join } from 'node:path'

export interface TlsFiles {
  cert: string
  key: string
  /** SHA-256 as browsers show it, to compare before accepting the certificate. */
  fingerprint: string
}

const YEARS = 10
const pem = (label: string, der: ArrayBuffer) =>
  `-----BEGIN ${label}-----\n${Buffer.from(der)
    .toString('base64')
    .match(/.{1,64}/g)!
    .join('\n')}\n-----END ${label}-----\n`

/** A self-signed certificate for this host's names and addresses. */
export async function selfSigned(host = hostname(), ips = addresses(), now = Date.now()): Promise<{ cert: string; key: string }> {
  const x509 = await import('@peculiar/x509')
  const alg = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }
  const keys = (await crypto.subtle.generateKey(alg, true, ['sign', 'verify'])) as CryptoKeyPair
  const names = [...new Set([host, ...(host.includes('.') ? [] : [`${host}.local`]), 'localhost'])].filter((n) => /^[A-Za-z0-9.-]+$/.test(n))
  const cert = await x509.X509CertificateGenerator.createSelfSigned(
    {
      serialNumber: Buffer.from(crypto.getRandomValues(new Uint8Array(15)))
        .toString('hex')
        .replace(/^./, '1'),
      name: 'CN=Quadeck',
      notBefore: new Date(now - 86_400_000),
      notAfter: new Date(now + YEARS * 365 * 86_400_000),
      signingAlgorithm: alg,
      keys,
      extensions: [
        new x509.BasicConstraintsExtension(false, undefined, true),
        new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true),
        new x509.ExtendedKeyUsageExtension(['1.3.6.1.5.5.7.3.1']),
        new x509.SubjectAlternativeNameExtension([...names.map((value) => ({ type: 'dns' as const, value })), ...ips.map((value) => ({ type: 'ip' as const, value }))]),
      ],
    },
    crypto,
  )
  return { cert: pem('CERTIFICATE', cert.rawData), key: pem('PRIVATE KEY', (await crypto.subtle.exportKey('pkcs8', keys.privateKey)) as ArrayBuffer) }
}

const addresses = () => [
  '127.0.0.1',
  ...Object.values(networkInterfaces())
    .flatMap((l) => l ?? [])
    .filter((i) => i.family === 'IPv4' && !i.internal)
    .map((i) => i.address),
]

export function fingerprint(certPem: string): string {
  const der = Buffer.from(certPem.split('-----END')[0]!.replace(/-----BEGIN [A-Z ]+-----/, ''), 'base64')
  return new Bun.CryptoHasher('sha256').update(der).digest('hex').toUpperCase().match(/../g)!.join(':')
}

/**
 * The certificate to serve: the files named in the configuration, else the one in the data directory,
 * made on the first start. It is kept for good: a new one would bring the browsers' warning back.
 */
export async function tlsFiles(dataDir: string, own?: { cert: string; key: string }): Promise<TlsFiles> {
  if (own) {
    const cert = readFileSync(own.cert, 'utf8')
    return { cert, key: readFileSync(own.key, 'utf8'), fingerprint: fingerprint(cert) }
  }
  const dir = join(dataDir, 'tls')
  const certPath = join(dir, 'cert.pem')
  const keyPath = join(dir, 'key.pem')
  if (!existsSync(certPath) || !existsSync(keyPath)) {
    const made = await selfSigned()
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeFileSync(keyPath, made.key, { mode: 0o600 })
    chmodSync(keyPath, 0o600)
    writeFileSync(certPath, made.cert, { mode: 0o600 })
  }
  const cert = readFileSync(certPath, 'utf8')
  return { cert, key: readFileSync(keyPath, 'utf8'), fingerprint: fingerprint(cert) }
}
