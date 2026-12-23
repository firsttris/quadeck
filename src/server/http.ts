import { m } from '~/paraglide/messages'
import { currentLang, msg } from '~/shared/i18n'
import { HttpError, requireSession, type Session } from './auth'
import { ActionError } from './hub'
import { localize, localizeResponse } from './lang'

export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError || e instanceof ActionError) return Response.json({ error: localize(e.message, currentLang()) }, { status: e.status })
  console.error('[quadeck]', e)
  return Response.json({ error: localize((e as Error).message || msg(m.http_error_internal), currentLang()) }, { status: 500 })
}

/** Wraps a server-route handler: requires a session (and CSRF token for writes) and maps errors to JSON. */
export function authed<C extends { request: Request }>(fn: (ctx: C, session: Session) => Promise<Response> | Response) {
  return async (ctx: C) => {
    try {
      return await localizeResponse(await fn(ctx, requireSession(ctx.request)))
    } catch (e) {
      return errorResponse(e)
    }
  }
}

/** Default limit for JSON request bodies. */
export const JSON_MAX = 64 * 1024

/**
 * Parses a JSON body of at most `limit` bytes. Checks Content-Length first and stops reading as
 * soon as the limit is passed, so nobody can make the server buffer a huge body (login and setup
 * call this before any authentication).
 */
export async function readJson<T>(request: Request, limit = JSON_MAX): Promise<T> {
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) throw new HttpError(415, msg(m.http_error_jsonExpected))
  if (Number(request.headers.get('content-length')) > limit) throw new HttpError(413, msg(m.http_error_tooLarge))
  const text = await readLimited(request.body, limit)
  try {
    return JSON.parse(text) as T
  } catch {
    throw new HttpError(400, msg(m.http_error_invalidJson))
  }
}

/** A text body of at most `limit` bytes (same reading as readJson, for clients that send lines). */
export async function readText(request: Request, limit: number): Promise<string> {
  if (Number(request.headers.get('content-length')) > limit) throw new HttpError(413, msg(m.http_error_tooLarge))
  return readLimited(request.body, limit)
}

/** A body of at most `limit` bytes as it is (a picture). */
export async function readBytes(request: Pick<Request, 'headers' | 'body'>, limit: number): Promise<Uint8Array> {
  if (Number(request.headers.get('content-length')) > limit) throw new HttpError(413, msg(m.http_error_tooLarge))
  return bytes(request.body, limit)
}

/** Reads a stream as text and stops (cancelling it) as soon as it grows past the limit. */
export async function readLimited(body: ReadableStream<Uint8Array> | null, limit: number): Promise<string> {
  return new TextDecoder().decode(await bytes(body, limit))
}

async function bytes(body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array> {
  if (!body) return new Uint8Array()
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel().catch(() => {})
      throw new HttpError(413, msg(m.http_error_tooLarge))
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    all.set(c, at)
    at += c.length
  }
  return all
}
