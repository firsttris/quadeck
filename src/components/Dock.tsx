import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { APP_GROUPS, type AppId, appBadge, inPhoneDock } from '~/lib/apps'
import { useLiveState } from '~/lib/live'
import { m } from '~/paraglide/messages'
import { AppIcon } from './AppIcon'

/** The navigation: one icon per app at the bottom of every page, with what needs attention as a number.
 *  On phones only some of them; the others are on the start page (PHONE_HOME). */
export function Dock({ current }: { current?: AppId }) {
  const { snapshot } = useLiveState()
  const away = useScrolledDown(!!current)
  return (
    <nav aria-label={m.shell_nav_dock()} className={`dock glass ${away ? 'dock-away' : ''}`}>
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

/** Pointer this close to the lower edge: the dock is wanted. */
const EDGE = 24

/**
 * In an open app the dock makes room while reading on: true after scrolling down, until one scrolls
 * up, reaches the end of the page or moves the pointer to the lower edge.
 */
function useScrolledDown(on: boolean) {
  const [away, setAway] = useState(false)
  useEffect(() => {
    setAway(false)
    if (!on) return
    let last = window.scrollY
    const scroll = () => {
      const y = window.scrollY
      const end = y + window.innerHeight >= document.documentElement.scrollHeight - 4
      // small moves (a finger resting, content growing) change nothing
      if (!end && Math.abs(y - last) < 12) return
      setAway(!end && y > last && y > 0)
      last = y
    }
    const pointer = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.clientY >= window.innerHeight - EDGE) setAway(false)
    }
    window.addEventListener('scroll', scroll, { passive: true })
    window.addEventListener('pointermove', pointer, { passive: true })
    return () => {
      window.removeEventListener('scroll', scroll)
      window.removeEventListener('pointermove', pointer)
    }
  }, [on])
  return away
}
