import { Link } from '@tanstack/react-router'
import type { App } from '~/lib/apps'
import { m } from '~/paraglide/messages'
import type { IconSize } from '~/shared/layout'
import { AppIcon } from './AppIcon'
import { FOLDER_SIZE } from './Apps'

/** One of Quadeck's own apps on the start page of phones, where the dock has no room for it. */
export function OwnApp({ app, size, editing }: { app: App; size: IconSize; editing: boolean }) {
  const label = app.label()
  const body = (
    <>
      <span className={`ownapp ${FOLDER_SIZE[size]}`} data-size={size}>
        <AppIcon id={app.id} />
      </span>
      <span className="on-wallpaper max-w-[calc(100%+14px)] truncate text-[12px] font-medium">{label}</span>
    </>
  )
  if (editing)
    return (
      <button type="button" className="apptile card-handle h-full w-full cursor-grab" aria-label={m.overview_edit_move({ label })}>
        {body}
      </button>
    )
  return (
    <Link to={app.sections[0].to} className="apptile h-full" data-own-app={app.id}>
      {body}
    </Link>
  )
}
