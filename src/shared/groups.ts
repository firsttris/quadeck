// The apps of the start page lie in groups. An app that lies on the desktop by itself is alone in a
// group of its own, whose name starts with "~" and is never shown. No I/O here.

export const GROUP_MAX = 40
/** Where a link goes that was given no group. */
export const LINKS_GROUP = 'Links'
const ALONE = '~'

/** Whether a group is only there to hold one app that lies on the desktop by itself. */
export const isAlone = (group: { name: string; items: unknown[] }) => group.name.startsWith(ALONE) && group.items.length === 1

/** The group for an app on its own: named after its key, so two apps with one name never share it. */
export function aloneGroup(key: string): string {
  const id = key.length < GROUP_MAX ? key : `${key.slice(0, GROUP_MAX - 10)}#${hash(key)}`
  return ALONE + id
}

/** The name to show and to offer in forms; nothing for an app on its own. */
export const visibleGroup = (name: string) => (name.startsWith(ALONE) ? '' : name)

function hash(s: string): string {
  let h = 5381
  for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0
  return h.toString(36).padStart(7, '0')
}

/** Id of a group's block in the page layout and among the cards. */
export const groupId = (name: string) => `group:${name}`
export const isGroupId = (id: string) => id.startsWith('group:')
