// Pictures for the wallpaper from free sources on the internet: what the browser gets to see of them.

export const PICTURE_SOURCES = ['wallhaven', 'openverse', 'commons'] as const
export type PictureSource = (typeof PICTURE_SOURCES)[number]
export const PICTURE_SOURCE_NAMES: Record<PictureSource, string> = { wallhaven: 'Wallhaven', openverse: 'Openverse', commons: 'Wikimedia Commons' }

/** Who made a picture, and where it is from. Shown wherever the picture can be chosen. */
export interface PictureCredit {
  source: PictureSource
  title: string
  author?: string
  license?: string
  /** Its page at the source. */
  page: string
}

export interface FoundPicture extends PictureCredit {
  id: string
  width: number
  height: number
}

export interface PictureResults {
  items: FoundPicture[]
  more: boolean
}
