import type { AuthenticationResponseJSON } from '@simplewebauthn/server'
import { createFileRoute } from '@tanstack/react-router'
import { m } from '~/paraglide/messages'
import { beginAttempt, createSession, HttpError, sessionCookie } from '~/server/auth'
import { errorResponse, readJson } from '~/server/http'
import { verifyLogin } from '~/server/passkeys'
import { msg } from '~/shared/i18n'

export const Route = createFileRoute('/api/auth/passkey/login')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = await readJson<{ response?: AuthenticationResponseJSON }>(request)
          const finish = beginAttempt(request)
          let ok = false
          try {
            ok = !!body.response && (await verifyLogin(request, body.response))
          } finally {
            finish(ok)
          }
          if (!ok) throw new HttpError(401, msg(m.api_passkey_unknown))
          const { token } = createSession(request)
          return Response.json({ ok: true }, { headers: { 'set-cookie': sessionCookie(request, token) } })
        } catch (e) {
          return errorResponse(e)
        }
      },
    },
  },
})
