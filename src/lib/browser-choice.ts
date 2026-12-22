// A look the user picks per browser (color theme, wallpaper): kept in localStorage and set as a data
// attribute on <html> by a script in <head>, before the first paint, so the page never flashes in
// the default. Everything visual then follows from the attribute in styles.css.

import { useSyncExternalStore } from 'react'

export function browserChoice<T extends string>({ key, attribute, values, fallback }: { key: string; attribute: string; values: readonly T[]; fallback: T }) {
  const is = (v: unknown): v is T => typeof v === 'string' && (values as readonly string[]).includes(v)
  const resolve = (stored: string | null): T => (is(stored) ? stored : fallback)
  const read = (): string | null => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  }

  const listeners = new Set<() => void>()
  let current: T | null = null

  return {
    is,
    resolve,
    /** The same as resolve(), as a script for <head>. */
    initScript: `(function(){var q;try{q=localStorage.getItem('${key}')}catch(e){}document.documentElement.dataset.${attribute}=${JSON.stringify(values)}.indexOf(q)>=0?q:'${fallback}'})()`,
    set(value: T) {
      try {
        localStorage.setItem(key, value)
      } catch {
        // only a convenience
      }
      current = value
      document.documentElement.dataset[attribute] = value
      for (const l of listeners) l()
    },
    use: (): T =>
      useSyncExternalStore(
        (l) => {
          listeners.add(l)
          return () => listeners.delete(l)
        },
        () => (current ??= resolve(read())),
        () => fallback,
      ),
  }
}
