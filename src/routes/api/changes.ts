import { createFileRoute } from '@tanstack/react-router'
import { authed } from '~/server/http'
import { privileged } from '~/server/privileged'

export const Route = createFileRoute('/api/changes')({
  server: { handlers: { GET: authed(async () => Response.json({ changes: await privileged().changes() })) } },
})
