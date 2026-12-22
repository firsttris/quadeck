import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { App, AppSection } from '~/lib/apps'
import { m } from '~/paraglide/messages'
import { AppIcon } from './AppIcon'
import { Glyph } from './Glyph'

/** An open app: it fills the screen between the top bar and the dock, the wallpaper shines through. */
export function AppWindow({ app, section, children }: { app: App; section: AppSection; children: ReactNode }) {
  return (
    <div className="window">
      <div className="window-head">
        <AppIcon id={app.id} className="size-8 shrink-0 rounded-[9px]" />
        <span className={`font-cond text-[19px] font-semibold ${app.sections.length > 1 ? 'max-md:sr-only' : ''}`}>{app.label()}</span>
        {app.sections.length > 1 && (
          <nav aria-label={app.label()} className="window-sections">
            {app.sections.map((s) => (
              <Link key={s.to} to={s.to} activeOptions={{ exact: true, includeSearch: false }} className="window-section" aria-current={s === section ? 'page' : undefined}>
                {s.label()}
              </Link>
            ))}
          </nav>
        )}
        <Link to="/" className="iconbtn window-close" aria-label={m.shell_window_close({ app: app.label() })} title={m.shell_window_toStart()}>
          <Glyph name="close" size={19} strokeWidth={2} />
        </Link>
      </div>
      {children}
    </div>
  )
}
