import { createFileRoute } from '@tanstack/react-router'
import { addDesk, moveToDesk, removeDesk, renameDesk } from '~/server/desks'
import { authed, readJson } from '~/server/http'

// The desktops of the start page: { name } adds one, { move, to } puts blocks on one. Like the
// layout, not blocked by read-only mode: it only changes the dashboard, never the host.
export const Route = createFileRoute('/api/layout/desks')({
  server: {
    handlers: {
      POST: authed(async ({ request }) => {
        const body = await readJson<{ name?: unknown; move?: unknown; to?: unknown }>(request)
        if (!('move' in body)) return Response.json(addDesk(body.name))
        moveToDesk(body.move, body.to)
        return Response.json({ ok: true })
      }),
      PUT: authed(async ({ request }) => {
        const body = await readJson<{ id?: unknown; name?: unknown }>(request)
        renameDesk(body.id, body.name)
        return Response.json({ ok: true })
      }),
      DELETE: authed(({ request }) => {
        removeDesk(new URL(request.url).searchParams.get('id'))
        return Response.json({ ok: true })
      }),
    },
  },
})
