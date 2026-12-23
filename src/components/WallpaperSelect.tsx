import { useState } from 'react'
import { pickMsg } from '~/i18n'
import { pickPicture, removeOwnWallpaper, setWallpaper, uploadWallpaper, useOwnWallpaper, useWallpaper, useWallpaperCredit, useWallpapers, type Wallpaper } from '~/lib/wallpaper'
import { m } from '~/paraglide/messages'
import { PICTURE_SOURCE_NAMES } from '~/shared/wallpapers'
import { BusyButton, useBusy } from './Busy'
import { Glyph } from './Glyph'
import { PictureSearch } from './PictureSearch'
import { useToast } from './Toast'

export const wallpaperLabel = (w: Wallpaper) => pickMsg({ harbor: m.wallpaper_harbor, mountains: m.wallpaper_mountains, calm: m.wallpaper_calm, own: m.wallpaper_own }, w)

/** Asks for a picture and makes it the wallpaper. */
export function useWallpaperUpload() {
  const say = useToast()
  const { run, busy } = useBusy()
  const upload = async () => {
    const file = await pickPicture()
    if (file) await run('upload', () => uploadWallpaper(file).catch((e) => say((e as Error).message, 'bad')))
  }
  return { upload, uploading: !!busy }
}

/** The picture behind the start page: a small preview each (Settings › Appearance and the start page's edit bar). */
export function WallpaperSelect() {
  const wallpaper = useWallpaper()
  const own = useOwnWallpaper()
  const say = useToast()
  const { upload, uploading } = useWallpaperUpload()
  const [searching, setSearching] = useState(false)
  const credit = useWallpaperCredit()
  return (
    <div className="flex flex-wrap gap-2">
      <div role="radiogroup" aria-label={m.wallpaper_label()} className="flex flex-wrap gap-2">
        {useWallpapers().map((w) => (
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
      <button type="button" className="btn sm min-h-9" onClick={() => setSearching(true)}>
        <Glyph name="search" size={14} strokeWidth={2} />
        {m.wallpaper_search_open()}
      </button>
      <BusyButton className="btn sm min-h-9" busy={uploading} busyLabel={m.common_working()} onClick={() => void upload()}>
        <Glyph name="image" size={14} strokeWidth={2} />
        {own ? m.wallpaper_replace() : m.wallpaper_upload()}
      </BusyButton>
      {own && (
        <button type="button" className="btn sm min-h-9" onClick={() => removeOwnWallpaper().catch((e) => say((e as Error).message, 'bad'))}>
          {m.wallpaper_remove()}
        </button>
      )}
      {credit && (
        <p className="m-0 w-full text-[12px] text-muted">
          {m.wallpaper_credit()}{' '}
          <a href={credit.page} target="_blank" rel="noreferrer">
            {credit.title}
          </a>
          {[credit.author, credit.license, PICTURE_SOURCE_NAMES[credit.source]].filter(Boolean).map((x) => ` · ${x}`)}
        </p>
      )}
      <PictureSearch open={searching} onClose={() => setSearching(false)} />
    </div>
  )
}
