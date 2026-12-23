import { createFileRoute } from '@tanstack/react-router'
import { authed, readBytes } from '~/server/http'
import { removeWallpaper, saveWallpaper, WALLPAPER_MAX, wallpaperResponse } from '~/server/wallpaper'
import { forgetCredit } from '~/server/wallpaper-search'

// The user's own wallpaper. Like the layout, not blocked by read-only mode: it only changes the
// dashboard, never the host.
export const Route = createFileRoute('/api/wallpaper')({
  server: {
    handlers: {
      GET: authed(({ request }) => wallpaperResponse(request)),
      PUT: authed(async ({ request }) => {
        saveWallpaper(await readBytes(request, WALLPAPER_MAX))
        forgetCredit()
        return Response.json({ ok: true })
      }),
      DELETE: authed(() => {
        removeWallpaper()
        forgetCredit()
        return Response.json({ ok: true })
      }),
    },
  },
})
