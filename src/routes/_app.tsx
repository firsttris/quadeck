import { createFileRoute, Outlet, redirect, useRouterState } from '@tanstack/react-router'
import { type MouseEvent, useEffect, useState } from 'react'
import { ActionsProvider } from '~/components/Actions'
import { AppWindow } from '~/components/AppWindow'
import { CommandPalette } from '~/components/CommandPalette'
import { Dock } from '~/components/Dock'
import { JobsProvider } from '~/components/Jobs'
import { ToastProvider } from '~/components/Toast'
import { TopBar } from '~/components/TopBar'
import { UnlockProvider } from '~/components/Unlock'
import { setCsrfToken } from '~/lib/api'
import { appAt } from '~/lib/apps'
import { LiveProvider } from '~/lib/live'
import { getInitialSnapshot } from '~/lib/server-fns'

export const Route = createFileRoute('/_app')({
  beforeLoad: ({ context }) => {
    if (context.auth.state === 'setup') throw redirect({ to: '/setup' })
    if (context.auth.state !== 'ok') throw redirect({ to: '/login' })
    return { csrf: context.auth.csrf, readonly: context.auth.readonly }
  },
  loader: () => getInitialSnapshot(),
  staleTime: Infinity, // live updates come via SSE
  component: AppLayout,
})

function AppLayout() {
  const initial = Route.useLoaderData()
  const { csrf, readonly } = Route.useRouteContext()
  setCsrfToken(csrf)
  useEffect(() => setCsrfToken(csrf), [csrf])
  const [palette, setPalette] = useState(false)
  // the page that is shown, not the one that is still loading: the window changes together with its content
  const open = appAt(useRouterState({ select: (s) => s.matches.at(-1)?.pathname ?? '/' }))
  const page = (
    <main id="main" className="page">
      <Outlet />
    </main>
  )
  return (
    <ToastProvider>
      <LiveProvider initial={initial}>
        <UnlockProvider>
          <JobsProvider>
            <ActionsProvider readonly={readonly}>
              <div className="shell" data-open={open?.app.id} onClickCapture={rememberOrigin}>
                <div className="wallpaper" aria-hidden="true" />
                <TopBar start={!open} onSearch={() => setPalette(true)} />
                {open ? <AppWindow {...open}>{page}</AppWindow> : page}
                <Dock current={open?.app.id} />
              </div>
              <CommandPalette open={palette} onOpenChange={setPalette} />
            </ActionsProvider>
          </JobsProvider>
        </UnlockProvider>
      </LiveProvider>
    </ToastProvider>
  )
}

/** An app grows out of what was clicked: the dock icon, a widget's button (styles.css, .window). */
function rememberOrigin(e: MouseEvent<HTMLDivElement>) {
  const el = (e.target as Element).closest('a, button')
  if (!el) return
  const r = el.getBoundingClientRect()
  e.currentTarget.style.setProperty('--from-x', `${r.x + r.width / 2}px`)
  e.currentTarget.style.setProperty('--from-y', `${r.y + r.height / 2}px`)
}
