import { createFileRoute } from '@tanstack/react-router'
import { confirmPassword } from '~/server/auth'
import { authed, readJson } from '~/server/http'
import { registrationOptions } from '~/server/passkeys'

// The challenge for a new passkey; asks for the admin password once more
export const Route = createFileRoute('/api/auth/passkeys/options')({
  server: {
    handlers: {
      POST: authed(async ({ request }, session) => {
        const body = await readJson<{ password?: unknown }>(request)
        await confirmPassword(request, body.password)
        return Response.json(await registrationOptions(request, session.id))
      }),
    },
  },
})
