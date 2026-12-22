import { pickMsg } from '~/i18n'
import { setWallpaper, useWallpaper, WALLPAPERS, type Wallpaper } from '~/lib/wallpaper'
import { m } from '~/paraglide/messages'

export const wallpaperLabel = (w: Wallpaper) => pickMsg({ harbor: m.wallpaper_harbor, mountains: m.wallpaper_mountains, calm: m.wallpaper_calm }, w)

/** The picture behind the start page: a small preview each (Settings › Appearance and the start page's edit bar). */
export function WallpaperSelect() {
  const wallpaper = useWallpaper()
  return (
    <div role="radiogroup" aria-label={m.wallpaper_label()} className="flex flex-wrap gap-2">
      {WALLPAPERS.map((w) => (
        <button
          key={w}
          type="button"
          role="radio"
          aria-checked={wallpaper === w}
          className={`flex min-h-9 items-center gap-2 rounded-lg border py-1 pr-2.5 pl-1 text-[13px] ${wallpaper === w ? 'border-accent text-fg' : 'border-rim-strong text-subtle hover:border-dim hover:text-fg'}`}
          onClick={() => setWallpaper(w)}
        >
          <span className={`wallpaper-${w} h-[26px] w-[42px] rounded-[5px]`} aria-hidden="true" />
          {wallpaperLabel(w)}
        </button>
      ))}
    </div>
  )
}
