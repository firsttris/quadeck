import { createFileRoute } from '@tanstack/react-router'
import { endSession } from '~/server/auth'
import { authed } from '~/server/http'

export const Route = createFileRoute('/api/auth/sessions/$id')({
  server: {
    handlers: {
      DELETE: authed(({ params }: { request: Request; params: { id: string } }) => {
        endSession(params.id)
        return Response.json({ ok: true })
      }),
    },
  },
})
