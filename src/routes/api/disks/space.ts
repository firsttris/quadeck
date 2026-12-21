import { createFileRoute } from '@tanstack/react-router'
import { m } from '~/paraglide/messages'
import { HttpError } from '~/server/auth'
import { authed, readJson } from '~/server/http'
import { privileged } from '~/server/privileged'
import { unlockToken } from '~/server/unlock-sessions'
import { msg } from '~/shared/i18n'

// GET ?mount=…&path=…: the last scan of a file system (the folder at path, a few levels deep) and
// whether one runs. POST { mount, action: 'scan' | 'cancel' }. Nothing on the host changes; what lies
// outside the areas of the file explorer (the system disk) needs the unlock, for reading too.
export const Route = createFileRoute('/api/disks/space')({
  server: {
    handlers: {
      GET: authed(async ({ request }, session) => {
        const q = new URL(request.url).searchParams
        const mount = q.get('mount') ?? ''
        return Response.json(await privileged().diskSpace(unlockToken(session.id), mount, q.get('path') ?? mount))
      }),
      POST: authed(async ({ request }, session) => {
        const b = await readJson<{ mount?: unknown; action?: unknown }>(request)
        if (typeof b.mount !== 'string' || (b.action !== 'scan' && b.action !== 'cancel')) throw new HttpError(400, msg(m.common_errors_unknownRequest))
        await privileged().diskSpaceScan(unlockToken(session.id), b.mount, b.action)
        return Response.json({ ok: true })
      }),
    },
  },
})
