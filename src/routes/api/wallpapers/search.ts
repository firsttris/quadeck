import { createFileRoute } from '@tanstack/react-router'
import { m } from '~/paraglide/messages'
import { HttpError } from '~/server/auth'
import { authed } from '~/server/http'
import { isSource, searchPictures } from '~/server/wallpaper-search'
import { msg } from '~/shared/i18n'

// Pictures for the wallpaper from a source on the internet, only asked when somebody looks for one.
export const Route = createFileRoute('/api/wallpapers/search')({
  server: {
    handlers: {
      GET: authed(async ({ request }) => {
        const p = new URL(request.url).searchParams
        const source = p.get('source')
        const page = Number(p.get('page') ?? 1)
        if (!isSource(source) || !Number.isInteger(page) || page < 1 || page > 100) throw new HttpError(400, msg(m.http_error_invalidJson))
        return Response.json(await searchPictures(source, p.get('q') ?? '', page))
      }),
    },
  },
})
