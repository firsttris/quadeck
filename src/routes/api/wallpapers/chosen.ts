import { createFileRoute } from '@tanstack/react-router'
import { m } from '~/paraglide/messages'
import { HttpError } from '~/server/auth'
import { authed, readJson } from '~/server/http'
import { choosePicture, isSource, wallpaperCredit } from '~/server/wallpaper-search'
import { msg } from '~/shared/i18n'

// The picture found on the internet that is the own wallpaper now: who made it, and choosing one.
// Like the upload (api/wallpaper), not blocked by read-only mode.
export const Route = createFileRoute('/api/wallpapers/chosen')({
  server: {
    handlers: {
      GET: authed(() => Response.json({ credit: wallpaperCredit() ?? null })),
      POST: authed(async ({ request }) => {
        const { source, id } = await readJson<{ source?: unknown; id?: unknown }>(request)
        if (!isSource(source) || typeof id !== 'string') throw new HttpError(404, msg(m.wallpaper_search_gone))
        return Response.json({ credit: await choosePicture(source, id) })
      }),
    },
  },
})
