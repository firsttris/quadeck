import { createFileRoute } from '@tanstack/react-router'
import { m } from '~/paraglide/messages'
import { HttpError } from '~/server/auth'
import { authed, readJson } from '~/server/http'
import { setCardFlags } from '~/server/layout'
import { msg } from '~/shared/i18n'

// { id, hidden } and { id, folder }: what is stored about a built-in card or a group of apps.
export const Route = createFileRoute('/api/layout/hidden')({
  server: {
    handlers: {
      POST: authed(async ({ request }) => {
        const body = await readJson<{ id?: unknown; hidden?: unknown; folder?: unknown }>(request)
        const flags = { ...(typeof body.hidden === 'boolean' && { hidden: body.hidden }), ...(typeof body.folder === 'boolean' && { folder: body.folder }) }
        if (typeof body.id !== 'string' || !Object.keys(flags).length) throw new HttpError(400, msg(m.api_layout_idHiddenRequired))
        setCardFlags(body.id, flags)
        return Response.json({ ok: true })
      }),
    },
  },
})
