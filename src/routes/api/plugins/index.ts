import { createFileRoute } from '@tanstack/react-router'
import { m } from '~/paraglide/messages'
import { HttpError } from '~/server/auth'
import { assertWritable } from '~/server/guard'
import { authed, readJson } from '~/server/http'
import { listPlugins, pluginsDir, setPluginEnabled } from '~/server/plugins'
import { privileged } from '~/server/privileged'
import { unlockToken } from '~/server/unlock-sessions'
import { msg } from '~/shared/i18n'

// GET: the plugins in the plugins folder, what each widget reads, and which are on.
// POST (unlock): { name, enabled } – a plugin can fetch addresses and run its script, so
// switching one on is an admin decision like any other change to the server.
export const Route = createFileRoute('/api/plugins/')({
  server: {
    handlers: {
      GET: authed(async () => Response.json({ dir: pluginsDir(), plugins: listPlugins() })),
      POST: authed(async ({ request }, session) => {
        assertWritable()
        const b = await readJson<{ name?: unknown; enabled?: unknown }>(request)
        if (typeof b.name !== 'string' || typeof b.enabled !== 'boolean') throw new HttpError(400, msg(m.api_shares_nothingToChange))
        await privileged().check(unlockToken(session.id))
        try {
          setPluginEnabled(b.name, b.enabled)
        } catch (e) {
          throw new HttpError(400, (e as Error).message)
        }
        return Response.json({ dir: pluginsDir(), plugins: listPlugins() })
      }),
    },
  },
})
