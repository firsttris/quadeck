import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { m } from '~/paraglide/messages'

/**
 * The first row of a page one below a section of an app (the Quadlet files, a new unit, one service,
 * browsing a backup): the way back, where you are, and the page's actions. As tall as the tabs of the
 * other pages. `heading`: the last part is the page's title; without it the page has its own.
 */
export function PageCrumbs({ to, parent, current, heading, children }: { to: '/units' | '/backups'; parent: string; current: string; heading?: boolean; children?: ReactNode }) {
  const Current = heading ? 'h1' : 'span'
  return (
    <div className="pagebar">
      <nav aria-label={m.service_crumbs()} className="flex min-w-0 grow items-center gap-2 text-[14px] text-muted">
        <Link to={to} activeOptions={{ exact: true }} className="text-subtle hover:text-fg">
          {parent}
        </Link>
        <span aria-hidden="true">›</span>
        <Current className="m-0 truncate text-[14px] font-medium text-fg">{current}</Current>
      </nav>
      {children && <div className="pagebar-actions">{children}</div>}
    </div>
  )
}
