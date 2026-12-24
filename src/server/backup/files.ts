import { readFileSync } from 'node:fs'
import { writeFileAtomic } from '../atomic'

export function writePrivate(path: string, content: string) {
  writeFileAtomic(path, content, { mode: 0o600 })
}

export function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** KEY=value lines; values never contain a newline (checked in parseSecrets). */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const l of text.split('\n')) {
    const i = l.indexOf('=')
    if (i > 0 && /^[A-Z0-9_]+$/.test(l.slice(0, i))) out[l.slice(0, i)] = l.slice(i + 1)
  }
  return out
}
