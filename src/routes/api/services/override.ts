import { createFileRoute } from '@tanstack/react-router'
import { m } from '~/paraglide/messages'
import { HttpError } from '~/server/auth'
import { authed, readJson } from '~/server/http'
import { hubReady } from '~/server/hub'
import { renameGroup } from '~/server/layout'
import { deleteOverride, saveOverride, setGroups, setHidden, validateOverride } from '~/server/overrides'
import { msg } from '~/shared/i18n'

// Service overrides from the UI (name, group, URL, icon, hidden, pinned); { onlyHidden } and
// { onlyGroup } change one field and leave the rest.
// Only touches the dashboard, so read-only mode does not block it.
function parseMove(raw: unknown): { key: string; group: string } {
  const { key, group } = (raw ?? {}) as Record<string, unknown>
  if (typeof key !== 'string' || typeof group !== 'string') throw new HttpError(400, msg(m.api_services_keyGroupRequired))
  return { key, group }
}

export const Route = createFileRoute('/api/services/override')({
  server: {
    handlers: {
      POST: authed(async ({ request }) => {
        const body = await readJson<Record<string, unknown>>(request)
        if (body.onlyHidden === true) {
          if (typeof body.key !== 'string' || typeof body.hidden !== 'boolean') throw new HttpError(400, msg(m.api_services_keyHiddenRequired))
          setHidden(body.key, body.hidden)
        } else if (body.onlyGroup === true) {
          // Drag and drop into another group, manual links included.
          setGroups([parseMove(body)])
        } else if (Array.isArray(body.moves)) {
          // A whole group: { moves: [{ key, group }], renamed: { from, to } } keeps its place on the desktop.
          if (!body.moves.length || body.moves.length > 200) throw new HttpError(400, msg(m.api_services_keyGroupRequired))
          const r = body.renamed as { from?: unknown; to?: unknown } | undefined
          const joins = !!r && (await hubReady()).snapshot().services.some((g) => g.name === r.to)
          setGroups(body.moves.map(parseMove))
          if (typeof r?.from === 'string' && typeof r.to === 'string') renameGroup(r.from, r.to, joins)
        } else {
          saveOverride(validateOverride(body))
        }
        void (await hubReady()).refreshServices()
        return Response.json({ ok: true })
      }),
      DELETE: authed(async ({ request }) => {
        const body = await readJson<{ key?: unknown }>(request)
        if (typeof body.key !== 'string') throw new HttpError(400, msg(m.api_services_keyRequired))
        deleteOverride(body.key)
        ;(await hubReady()).publish()
        return Response.json({ ok: true })
      }),
    },
  },
})
