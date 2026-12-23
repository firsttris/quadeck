import { createFileRoute } from '@tanstack/react-router'
import { m } from '~/paraglide/messages'
import { HttpError } from '~/server/auth'
import { authed } from '~/server/http'
import { isSource, previewResponse } from '~/server/wallpaper-search'
import { msg } from '~/shared/i18n'

export const Route = createFileRoute('/api/wallpapers/preview')({
  server: {
    handlers: {
      GET: authed(({ request }) => {
        const p = new URL(request.url).searchParams
        const source = p.get('source')
        if (!isSource(source)) throw new HttpError(404, msg(m.wallpaper_search_gone))
        return previewResponse(source, p.get('id') ?? '')
      }),
    },
  },
})
