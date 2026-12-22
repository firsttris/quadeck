import { Link } from '@tanstack/react-router'
import { APP_GROUPS, type AppId, appBadge } from '~/lib/apps'
import { useLiveState } from '~/lib/live'
import { m } from '~/paraglide/messages'
import { AppIcon } from './AppIcon'

/** The navigation: one icon per app at the bottom of every page, with what needs attention as a number. */
export function Dock({ current }: { current?: AppId }) {
  const { snapshot } = useLiveState()
  return (
    <nav aria-label={m.shell_nav_dock()} className="dock glass">
      {APP_GROUPS.map((group) => (
        <div key={group[0]!.id} className="dock-group">
          {group.map((app) => {
            const badge = appBadge(app.id, snapshot)
            return (
              <Link key={app.id} to={app.sections[0].to} className="dock-app" aria-current={app.id === current ? 'page' : undefined}>
                <AppIcon id={app.id} />
                <span className="dock-label">{app.label()}</span>
                {badge > 0 && <span className="dock-badge">{badge}</span>}
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )
}
