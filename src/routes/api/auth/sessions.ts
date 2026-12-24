import { createFileRoute } from '@tanstack/react-router'
import { endOtherSessions, listSessions } from '~/server/auth'
import { authed } from '~/server/http'

export const Route = createFileRoute('/api/auth/sessions')({
  server: {
    handlers: {
      GET: authed((_, session) => Response.json({ sessions: listSessions(session.id) })),
      // every session but this one
      DELETE: authed((_, session) => {
        endOtherSessions(session.id)
        return Response.json({ ok: true })
      }),
    },
  },
})
