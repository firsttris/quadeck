import { createFileRoute } from '@tanstack/react-router'
import { clearedSessionCookie, destroySession } from '~/server/auth'
import { authed } from '~/server/http'
import { privileged } from '~/server/privileged'
import { takeUnlockTokens } from '~/server/unlock-sessions'

export const Route = createFileRoute('/api/auth/logout')({
  server: {
    handlers: {
      POST: authed(async ({ request }, session) => {
        for (const token of takeUnlockTokens(session.id))
          await privileged()
            .lock(token)
            .catch(() => {})
        destroySession(request)
        return Response.json({ ok: true }, { headers: { 'set-cookie': clearedSessionCookie(request) } })
      }),
    },
  },
})
