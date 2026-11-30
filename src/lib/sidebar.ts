// The sidebar on wide screens: open (icons and names) or collapsed to a rail of icons, per browser
// (localStorage), set on <html data-sidebar> before the first paint so the page does not jump.
// Phones always get the drawer.

import { useSyncExternalStore } from 'react'

const KEY = 'quadeck-sidebar'

export const SIDEBAR_INIT_SCRIPT = `(function(){var q;try{q=localStorage.getItem('${KEY}')}catch(e){}document.documentElement.dataset.sidebar=q==='collapsed'?'collapsed':'open'})()`

const listeners = new Set<() => void>()
let current: boolean | null = null

const snapshot = (): boolean => (current ??= document.documentElement.dataset.sidebar === 'collapsed')

export function setSidebarCollapsed(collapsed: boolean) {
  try {
    localStorage.setItem(KEY, collapsed ? 'collapsed' : 'open')
  } catch {
    // only a convenience
  }
  current = collapsed
  document.documentElement.dataset.sidebar = collapsed ? 'collapsed' : 'open'
  for (const l of listeners) l()
}

export function useSidebarCollapsed(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    snapshot,
    () => false, // server render: the init script already set the real state on <html>
  )
}
