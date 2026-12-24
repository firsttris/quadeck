import { createFileRoute } from '@tanstack/react-router'
import { confirmPassword, HttpError, setPassword } from '~/server/auth'
import { authed, readJson } from '~/server/http'

// Changes the admin password; every other session ends, this one stays
export const Route = createFileRoute('/api/auth/password')({
  server: {
    handlers: {
      POST: authed(async ({ request }, session) => {
        const body = await readJson<{ current?: unknown; password?: unknown }>(request)
        await confirmPassword(request, body.current)
        await setPassword(typeof body.password === 'string' ? body.password : '', session.id).catch((e) => {
          throw new HttpError(400, (e as Error).message)
        })
        return Response.json({ ok: true })
      }),
    },
  },
})
