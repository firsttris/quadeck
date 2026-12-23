import { pickMsg } from '~/i18n'
import { GROUP_LOOKS, setGroupLook, useGroupLook } from '~/lib/group-look'
import { m } from '~/paraglide/messages'

/** A pane behind each group of the start page, or none. */
export function GroupLookSelect() {
  const look = useGroupLook()
  return (
    <div className="flex gap-1.5" role="radiogroup" aria-label={m.wallpaper_groups()}>
      {GROUP_LOOKS.map((g) => (
        <button key={g} type="button" role="radio" aria-checked={look === g} className={`seg ${look === g ? 'on' : ''}`} onClick={() => setGroupLook(g)}>
          {pickMsg({ glass: m.wallpaper_groups_glass, none: m.wallpaper_groups_none }, g)}
        </button>
      ))}
    </div>
  )
}
