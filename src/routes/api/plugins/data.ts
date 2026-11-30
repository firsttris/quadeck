import { createFileRoute } from '@tanstack/react-router'
import { HttpError } from '~/server/auth'
import { authed } from '~/server/http'
import { pluginData } from '~/server/plugins'
import { currentLang } from '~/shared/i18n'

// GET ?plugin=&widget= : a widget's rows, fetched on the server on the widget's own interval.
export const Route = createFileRoute('/api/plugins/data')({
  server: {
    handlers: {
      GET: authed(async ({ request }) => {
        const q = new URL(request.url).searchParams
        const plugin = q.get('plugin') ?? ''
        const widget = q.get('widget') ?? ''
        try {
          return Response.json(await pluginData(plugin, widget, currentLang()))
        } catch (e) {
          throw new HttpError(404, (e as Error).message)
        }
      }),
    },
  },
})
