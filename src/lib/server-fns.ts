import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import type { Lang } from '~/shared/i18n'

export type AuthState = ({ state: 'setup' } | { state: 'login'; passkeys: boolean } | { state: 'ok'; csrf: string; readonly: boolean }) & {
  lang: Lang
  /** Set when the page came over plain HTTP straight from Quadeck: the port that serves it encrypted. */
  httpsPort?: number
}

export const getAuthState = createServerFn({ method: 'GET' }).handler(async (): Promise<AuthState> => {
  const { getSession, hasPassword, ensureSetupToken, isHttps } = await import('~/server/auth')
  const { config } = await import('~/server/config')
  const { requestLang } = await import('~/server/lang')
  const request = getRequest()
  const lang = requestLang(request)
  // behind a proxy the address of the other port is not known here
  const httpsPort = !isHttps(request) && !request.headers.has('x-forwarded-for') ? (globalThis as { __quadeckHttps?: number }).__quadeckHttps : undefined
  if (!hasPassword()) {
    ensureSetupToken()
    return { state: 'setup', lang, httpsPort }
  }
  const s = getSession(getRequest())
  if (s) {
    // Notifications follow the language the UI was last shown in (see rememberUiLang).
    const { rememberUiLang } = await import('~/server/notify')
    rememberUiLang(lang)
    return { state: 'ok', csrf: s.csrf, readonly: config().readonly, lang, httpsPort }
  }
  const { hasPasskeys } = await import('~/server/passkeys')
  return { state: 'login', passkeys: hasPasskeys(), lang, httpsPort }
})

export const getInitialSnapshot = createServerFn({ method: 'GET' }).handler(async () => {
  const { requireSession } = await import('~/server/auth')
  const { hubReady } = await import('~/server/hub')
  const { localizeDeep, requestLang } = await import('~/server/lang')
  requireSession(getRequest())
  return localizeDeep((await hubReady()).snapshot(), requestLang(getRequest()))
})

export const getDashboardLayout = createServerFn({ method: 'GET' }).handler(async () => {
  const { requireSession } = await import('~/server/auth')
  const { getLayout } = await import('~/server/layout')
  const { deskOfCookie } = await import('~/shared/desks')
  requireSession(getRequest())
  const layout = getLayout()
  return { ...layout, desk: deskOfCookie(getRequest().headers.get('cookie'), layout.desks) }
})
