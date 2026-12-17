import { createFileRoute } from '@tanstack/react-router'
import { m } from '~/paraglide/messages'
import { HttpError } from '~/server/auth'
import { authed, readJson } from '~/server/http'
import { rememberUiLang } from '~/server/notify'
import { isLang, msg } from '~/shared/i18n'

// The UI's language switch: e-mails and push messages follow it.
export const Route = createFileRoute('/api/lang')({
  server: {
    handlers: {
      POST: authed(async ({ request }) => {
        const { lang } = await readJson<{ lang?: unknown }>(request)
        if (!isLang(lang)) throw new HttpError(400, msg(m.api_lang_invalid))
        rememberUiLang(lang)
        return Response.json({ ok: true })
      }),
    },
  },
})
