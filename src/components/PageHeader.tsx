import type { ReactNode } from 'react'

/**
 * What the page is about and its main actions. The window's header already names the app and the
 * section, so the title is only there for screen readers, unless the page is one below them
 * (`sub`: the Quadlet files, a new unit, browsing a backup).
 */
export function PageHeader({ title, subtitle, sub, children }: { title: string; subtitle: ReactNode; sub?: boolean; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-[14px]">
      <div className="min-w-0 grow">
        <h1 className={sub ? 'm-0 font-cond text-[24px] font-semibold' : 'sr-only'}>{title}</h1>
        <p className="m-0 text-subtle">{subtitle}</p>
      </div>
      {children}
    </header>
  )
}
