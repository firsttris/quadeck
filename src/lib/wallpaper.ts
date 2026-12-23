// The picture behind the start page and, blurred, behind the open app: per browser, like the color
// theme. The pictures are in public/wallpapers, "calm" is drawn from the theme's own colors, "own" is
// the one the user has put on the server; which one shows is decided in styles.css.

import { useEffect, useSyncExternalStore } from 'react'
import { m } from '~/paraglide/messages'
import type { PictureCredit, PictureSource } from '~/shared/wallpapers'
import { api, csrfHeaders } from './api'
import { browserChoice } from './browser-choice'

export const WALLPAPERS = ['harbor', 'mountains', 'calm', 'own'] as const
export type Wallpaper = (typeof WALLPAPERS)[number]

const choice = browserChoice({ key: 'quadeck-wallpaper', attribute: 'wallpaper', values: WALLPAPERS, fallback: 'harbor' })

export const resolveWallpaper = choice.resolve
export const WALLPAPER_INIT_SCRIPT = choice.initScript
export const setWallpaper = choice.set
export const useWallpaper = choice.use

// ---------- the user's own picture ----------

const URL_PATH = '/api/wallpaper'
/** Longest side of the picture that is sent: sharp on a 4K screen, a few MB at most. */
const LONGEST = 3840

let hasOwn: boolean | undefined
const listeners = new Set<() => void>()
function setOwn(on: boolean) {
  hasOwn = on
  for (const l of listeners) l()
}

/** The picture is gone: another wallpaper where it was shown, any other choice stays. */
function leaveOwn() {
  if (document.documentElement.dataset.wallpaper === 'own') setWallpaper('harbor')
}

/** Whether there is a picture of the user's own on the server; false until that is known. */
export function useOwnWallpaper(): boolean {
  useEffect(() => {
    if (hasOwn !== undefined) return
    fetch(URL_PATH)
      .then((r) => {
        void r.body?.cancel() // only the status counts; unread, the request would stay open
        setOwn(r.ok)
        if (r.status === 404) leaveOwn() // deleted in another browser
      })
      .catch(() => setOwn(false))
  }, [])
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => hasOwn === true,
    () => false,
  )
}

/** The wallpapers that can be chosen now. */
export const useWallpapers = (): readonly Wallpaper[] => {
  const own = useOwnWallpaper()
  return own ? WALLPAPERS : WALLPAPERS.filter((w) => w !== 'own')
}

/** Lets the user pick a picture; undefined: they closed the dialog. */
export const pickPicture = () =>
  new Promise<File | undefined>((done) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => done(input.files?.[0])
    input.oncancel = () => done(undefined)
    input.click()
  })

/** Scaled down and as a JPEG: any format the browser can show works, and what the camera wrote into it (the place) stays behind. */
async function prepare(file: File): Promise<Blob> {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error(m.wallpaper_error_type())
  })
  const scale = Math.min(1, LONGEST / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error(m.wallpaper_error_type()))), 'image/jpeg', 0.88))
}

/** Sends the picture and shows it. */
export async function uploadWallpaper(file: File) {
  const body = await prepare(file)
  const res = await fetch(URL_PATH, { method: 'PUT', headers: { ...csrfHeaders(), 'content-type': body.type }, body, credentials: 'same-origin' })
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? m.common_http({ status: res.status }))
  showOwn(null)
}

/** Shows the picture that has just been put on the server. */
function showOwn(from: PictureCredit | null) {
  // the address is the same as before, so the page would go on showing the old one
  document.documentElement.style.setProperty('--own-wallpaper', `url('${URL_PATH}?${Date.now()}')`)
  credit = from
  setOwn(true)
  setWallpaper('own')
}

/** Has the server fetch a picture that was found, and shows it. */
export async function choosePicture({ source, id }: { source: PictureSource; id: string }) {
  const r = await api<{ credit: PictureCredit }>('/api/wallpapers/chosen', { method: 'POST', body: { source, id } })
  showOwn(r.credit)
}

/** Who made the own wallpaper, when it was found on the internet; undefined: not known yet. */
let credit: PictureCredit | null | undefined
export function useWallpaperCredit(): PictureCredit | undefined {
  const own = useOwnWallpaper()
  useEffect(() => {
    if (!own || credit !== undefined) return
    api<{ credit: PictureCredit | null }>('/api/wallpapers/chosen', { method: 'GET' })
      .then((r) => {
        if (credit !== undefined) return // another picture was set in the meantime
        credit = r.credit
        for (const l of listeners) l()
      })
      .catch(() => {}) // only a line of text
  }, [own])
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => (own && credit) || undefined,
    () => undefined,
  )
}

export async function removeOwnWallpaper() {
  await api(URL_PATH, { method: 'DELETE' })
  credit = null
  setOwn(false)
  leaveOwn()
}
