// Several desktops on the start page: each block (a group, an app on its own, a widget) lies on one
// of them. The first is always there; what is on none of the others lies on it.

export interface Desk {
  id: string
  /** Empty: the first one before it was renamed. */
  name: string
}

export const MAIN_DESK = 'main'
export const DESKS_MAX = 8
export const DESK_NAME_MAX = 40

export interface Desks {
  desks: Desk[]
  /** Block → desktop, for those that are not on the first. */
  onDesk: Record<string, string>
}

export const deskOf = ({ desks, onDesk }: Desks, id: string): string => {
  const at = Object.hasOwn(onDesk, id) ? onDesk[id]! : MAIN_DESK
  return desks.some((d) => d.id === at) ? at : MAIN_DESK
}

/** Which one is open is up to each browser, but the server has to know it for the first paint. */
const COOKIE = 'quadeck_desk'
export const deskCookie = (id: string) => `${COOKIE}=${id}; path=/; max-age=31536000; samesite=lax`
export function deskOfCookie(cookie: string | null, desks: Desk[]): string {
  const id = new RegExp(`(?:^|;\\s*)${COOKIE}=([a-z0-9]+)`).exec(cookie ?? '')?.[1]
  return desks.some((d) => d.id === id) ? id! : MAIN_DESK
}
