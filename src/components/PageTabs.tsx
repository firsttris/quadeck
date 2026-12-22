import { Link, type LinkProps } from '@tanstack/react-router'
import type { ReactNode } from 'react'

export type PageTab = { key: string; label: string; count?: number; link: LinkProps }

/**
 * The parts of one page (underlined), its first row, with the page's actions on the right (children). Each part has its own address, so these are
 * links with aria-current, not a tab widget: Ctrl+click and the back button work as on any link.
 * Filters within a list are .seg chips (FilterChips), never this.
 */
export function PageTabs({ label, tabs, current, children }: { label: string; tabs: PageTab[]; current: string; children?: ReactNode }) {
  return (
    <div className="pagebar">
      <nav aria-label={label} className="tabbar">
        {tabs.map((t) => (
          // exact: the router would otherwise also mark a tab without search parameters on every other tab
          <Link key={t.key} {...t.link} activeOptions={{ exact: true }} className="tab" aria-current={t.key === current ? 'page' : undefined}>
            {t.label}
            {t.count !== undefined && <span className="tab-count">{t.count}</span>}
          </Link>
        ))}
      </nav>
      {children && <div className="pagebar-actions">{children}</div>}
    </div>
  )
}
