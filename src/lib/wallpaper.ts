// The picture behind the start page and, blurred, behind the open app: per browser, like the color
// theme. The pictures are in public/wallpapers, "calm" is drawn from the theme's own colors; which
// one shows is decided in styles.css.

import { browserChoice } from './browser-choice'

export const WALLPAPERS = ['harbor', 'mountains', 'calm'] as const
export type Wallpaper = (typeof WALLPAPERS)[number]

const choice = browserChoice({ key: 'quadeck-wallpaper', attribute: 'wallpaper', values: WALLPAPERS, fallback: 'harbor' })

export const resolveWallpaper = choice.resolve
export const WALLPAPER_INIT_SCRIPT = choice.initScript
export const setWallpaper = choice.set
export const useWallpaper = choice.use
