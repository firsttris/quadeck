import { createFileRoute } from '@tanstack/react-router'
import { ReverseProxy } from '~/components/ReverseProxy'
import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'

export const Route = createFileRoute('/_app/proxy')({
  head: () => ({ meta: [{ title: `${msg(m.proxy_title)} · Quadeck` }] }),
  component: () => (
    <>
      <h1 className="sr-only">{m.proxy_title()}</h1>
      <ReverseProxy />
    </>
  ),
})
