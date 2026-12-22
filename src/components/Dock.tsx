import { Link } from '@tanstack/react-router'
import { APP_GROUPS, type AppId, appBadge, inPhoneDock } from '~/lib/apps'
import { useLiveState } from '~/lib/live'
import { m } from '~/paraglide/messages'
import { AppIcon } from './AppIcon'

/** The navigation: one icon per app at the bottom of every page, with what needs attention as a number.
 *  On phones only some of them; the others are on the start page (PHONE_HOME). */
export function Dock({ current }: { current?: AppId }) {
  const { snapshot } = useLiveState()
  return (
    <nav aria-label={m.shell_nav_dock()} className="dock glass">
      {APP_GROUPS.map((group) => (
        <div key={group[0]!.id} className="dock-group">
          {group.map((app) => {
            const badge = appBadge(app.id, snapshot)
            return (
              <Link key={app.id} to={app.sections[0].to} className={inPhoneDock(app) ? 'dock-app' : 'dock-app dock-wide'} aria-current={app.id === current ? 'page' : undefined}>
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
