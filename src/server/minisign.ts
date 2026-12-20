// Verifies minisign signatures (https://jedisct1.github.io/minisign/) with WebCrypto's Ed25519:
// the release's SHA256SUMS is signed in CI, Quadeck checks it with the public key it ships with.
//
// Public key: base64 of "Ed" | key id (8) | Ed25519 key (32).
// Signature file: an untrusted comment, base64 of alg | key id (8) | signature (64) where alg is
// "ED" (signed: BLAKE2b-512 of the file, minisign's default) or "Ed" (the file itself, legacy),
// then "trusted comment: …" and the base64 global signature over signature | trusted comment.

const b64 = (s: string, what: string): Uint8Array => {
  const t = s.trim()
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(t)) throw new Error(`minisign: ${what} is not base64`)
  return new Uint8Array(Buffer.from(t, 'base64'))
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

/** The key line of a public key file, or the key line itself. */
function parsePublicKey(text: string) {
  const line = text
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('untrusted comment:'))
    .pop()
  const raw = b64(line ?? '', 'public key')
  if (raw.length !== 42 || raw[0] !== 0x45 || raw[1] !== 0x64) throw new Error('minisign: not an Ed25519 public key')
  return { keyId: raw.subarray(2, 10), key: raw.subarray(10) }
}

/** WebCrypto wants its own ArrayBuffer, not a view into a larger or shared one. */
const own = (b: Uint8Array) => new Uint8Array(b).buffer as ArrayBuffer

async function ed25519(key: Uint8Array, sig: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey('raw', own(key), { name: 'Ed25519' }, false, ['verify'])
  return crypto.subtle.verify({ name: 'Ed25519' }, k, own(sig), own(data))
}

/** Throws unless `sigText` is a valid signature of `message` by `publicKey`; returns the trusted comment. */
export async function verifyMinisign(message: Uint8Array, sigText: string, publicKey: string): Promise<{ trustedComment: string }> {
  const pk = parsePublicKey(publicKey)
  const lines = sigText.replace(/\r/g, '').split('\n')
  if (lines.length < 4 || !lines[0]!.startsWith('untrusted comment:') || !lines[2]!.startsWith('trusted comment: ')) throw new Error('minisign: not a signature file')
  const sig = b64(lines[1]!, 'signature')
  if (sig.length !== 74) throw new Error('minisign: signature has the wrong length')
  const alg = String.fromCharCode(sig[0]!, sig[1]!)
  if (alg !== 'ED' && alg !== 'Ed') throw new Error(`minisign: unknown signature algorithm ${alg}`)
  if (!same(sig.subarray(2, 10), pk.keyId)) throw new Error('minisign: signed with another key')
  const signature = sig.subarray(10)
  const signed = alg === 'ED' ? new Uint8Array(new Bun.CryptoHasher('blake2b512').update(message).digest()) : message
  if (!(await ed25519(pk.key, signature, signed))) throw new Error('minisign: the signature does not match the file')

  const trustedComment = lines[2]!.slice('trusted comment: '.length)
  const global = b64(lines[3]!, 'global signature')
  const both = new Uint8Array([...signature, ...new TextEncoder().encode(trustedComment)])
  if (global.length !== 64 || !(await ed25519(pk.key, global, both))) throw new Error('minisign: the trusted comment was changed')
  return { trustedComment }
}
