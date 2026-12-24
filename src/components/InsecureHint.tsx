import { useRouteContext } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { m } from '~/paraglide/messages'
import { Glyph } from './Glyph'

/** Above a password field on a page that came over plain HTTP: says so, and links to the encrypted address. */
export function InsecureHint() {
  const { httpsPort } = useRouteContext({ from: '__root__' }).auth
  const [link, setLink] = useState<string>()
  const [insecure, setInsecure] = useState(false)
  useEffect(() => {
    // localhost counts as secure: nothing leaves the machine
    setInsecure(!window.isSecureContext)
    const { hostname, pathname, search } = window.location
    if (httpsPort) setLink(`https://${hostname}:${httpsPort}${pathname}${search}`)
  }, [httpsPort])
  if (!insecure) return null
  return (
    <div role="note" data-testid="insecure-hint" className="flex gap-2 rounded-lg border border-warn-edge px-3 py-2 text-[12.5px] leading-relaxed text-warn-fg">
      <span className="mt-0.5 shrink-0">
        <Glyph name="unlock" size={15} />
      </span>
      <span>
        {m.shell_insecure_text()}{' '}
        {link && (
          <>
            <a href={link} className="font-medium text-accent underline">
              {m.shell_insecure_link()}
            </a>{' '}
            {m.shell_insecure_warning()}
          </>
        )}
      </span>
    </div>
  )
}
