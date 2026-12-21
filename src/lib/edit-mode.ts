// Edit mode of the start page: the button sits in the top bar (shell), the widgets on the page.

import { useSyncExternalStore } from 'react'

const listeners = new Set<() => void>()
let current = false

export function setEditMode(on: boolean) {
  current = on
  for (const l of listeners) l()
}

export const toggleEditMode = () => setEditMode(!current)

export function useEditMode(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
    () => false,
  )
}
