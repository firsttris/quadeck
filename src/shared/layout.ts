// Dashboard layout as stored and exchanged with the UI.
// Two scopes: "page" (what lies on the desktop: the app groups as "group:<name>" and the widgets)
// and "tiles" (the apps inside the groups, keyed by service key). Each scope keeps
// one layout per breakpoint. h = 0 means "automatic height" (measured).

export type LayoutScope = 'page' | 'tiles'

export interface GridItem {
  i: string
  x: number
  y: number
  w: number
  h: number
}

import { type Desks, MAIN_DESK } from './desks'
import type { WidgetInstance } from './widgets'

export interface DashboardLayout extends Desks {
  layouts: Record<LayoutScope, Record<string, GridItem[]>>
  hidden: string[] // ids of hidden cards and groups; "services" hides all apps
  /** Ids of the groups that are shown as a folder. */
  folders: string[]
  /** Widgets added from the catalog, in the order they were added. */
  widgets: WidgetInstance[]
  /** Size of the icons on the service tiles, for all of them. */
  iconSize: IconSize
}

export const ICON_SIZES = ['sm', 'md', 'lg'] as const
export type IconSize = (typeof ICON_SIZES)[number]
export const isIconSize = (v: unknown): v is IconSize => ICON_SIZES.includes(v as IconSize)

export const EMPTY_LAYOUT: DashboardLayout = { layouts: { page: {}, tiles: {} }, hidden: [], folders: [], widgets: [], iconSize: 'md', desks: [{ id: MAIN_DESK, name: '' }], onDesk: {} }
