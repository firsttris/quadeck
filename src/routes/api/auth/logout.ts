import { createFileRoute } from '@tanstack/react-router'
import { clearedSessionCookie, destroySession } from '~/server/auth'
import { authed } from '~/server/http'
import { privileged } from '~/server/privileged'
import { lockUnlockTokens } from '~/server/unlock-sessions'

export const Route = createFileRoute('/api/auth/logout')({
  server: {
    handlers: {
      POST: authed(async ({ request }, session) => {
        await lockUnlockTokens(session.id, (token) => privileged().lock(token)).catch(() => {})
        destroySession(request)
        return Response.json({ ok: true }, { headers: { 'set-cookie': clearedSessionCookie(request) } })
      }),
    },
  },
})
