import { createFileRoute } from '@tanstack/react-router'
import { m } from '~/paraglide/messages'
import { beginAttempt, checkSetupToken, createSession, HttpError, hasPassword, sessionCookie, setPassword } from '~/server/auth'
import { errorResponse, readJson } from '~/server/http'
import { msg } from '~/shared/i18n'

export const Route = createFileRoute('/api/auth/setup')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          if (hasPassword()) throw new HttpError(409, msg(m.api_auth_passwordAlreadySet))
          const body = await readJson<{ token?: unknown; password?: unknown }>(request)
          if (typeof body.token !== 'string' || typeof body.password !== 'string') throw new HttpError(400, msg(m.api_auth_tokenPasswordRequired))
          const finish = beginAttempt(request)
          let ok = false
          try {
            ok = checkSetupToken(body.token)
          } finally {
            // also when reading the token file throws, or the parallel-attempt slot stays taken
            finish(ok)
          }
          if (!ok) throw new HttpError(403, msg(m.api_auth_wrongSetupToken))
          await setPassword(body.password).catch((e) => {
            throw new HttpError(400, (e as Error).message)
          })
          const { token } = createSession(request)
          return Response.json({ ok: true }, { headers: { 'set-cookie': sessionCookie(request, token) } })
        } catch (e) {
          return errorResponse(e)
        }
      },
    },
  },
})
