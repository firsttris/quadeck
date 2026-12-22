import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export interface MenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
  /** Checkbox item (e.g. "start at boot"). */
  checked?: boolean
  /** Line above this item. */
  separator?: boolean
  /** Small caption above this item, for the items that follow. */
  caption?: string
}

export type MenuPosition = { left?: number; right?: number; top?: number; bottom?: number }

/**
 * An open menu, with fixed coordinates so that nothing cuts it off. Arrow keys, Home/End, Escape,
 * click outside. `place` gets the menu's height (0 before it is there) and is asked again when something scrolls; `onClose(true)`: the focus goes back.
 */
export function MenuPanel({
  label,
  items,
  place,
  opener,
  container,
  onClose,
}: {
  label: string
  items: MenuItem[]
  place: (height: number) => MenuPosition | null
  opener?: RefObject<HTMLElement | null>
  /** Where it is rendered: the open dialog it belongs to, else the page. */
  container?: Element
  onClose: (focus: boolean) => void
}) {
  const [pos, setPos] = useState<MenuPosition | null>(null)
  const menu = useRef<HTMLDivElement>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: place is a new function on every render and reads the current position
  useLayoutEffect(() => setPos(place(menu.current?.offsetHeight ?? 0)), [pos === null])

  // biome-ignore lint/correctness/useExhaustiveDependencies: place and onClose are new functions on every render
  useEffect(() => {
    const close = (e: Event) => {
      if (menu.current?.contains(e.target as Node) || opener?.current?.contains(e.target as Node)) return
      onClose(false)
    }
    // Scrolling moves the menu along with its button instead of closing it.
    const follow = () => setPos(place(menu.current?.offsetHeight ?? 0))
    document.addEventListener('pointerdown', close)
    window.addEventListener('scroll', follow, true)
    window.addEventListener('resize', follow)
    return () => {
      document.removeEventListener('pointerdown', close)
      window.removeEventListener('scroll', follow, true)
      window.removeEventListener('resize', follow)
    }
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: focus the first item once the menu has its position
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('[role^="menuitem"]:not([disabled])')?.focus({ preventScroll: true })
  }, [pos === null])

  const keys = (e: React.KeyboardEvent) => {
    const list = [...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])') ?? [])]
    const i = list.indexOf(document.activeElement as HTMLElement)
    const go = (n: number) => {
      e.preventDefault()
      list[(n + list.length) % list.length]?.focus()
    }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(list.length - 1)
    else if (e.key === 'Escape' || e.key === 'Tab') {
      // Escape closes the menu only, not the dialog it was opened in
      e.preventDefault()
      e.stopPropagation()
      onClose(true)
    }
  }

  if (!pos) return null
  return createPortal(
    <div
      ref={menu}
      role="menu"
      aria-label={label}
      onKeyDown={keys}
      className="fixed z-50 flex max-h-[calc(100dvh-16px)] min-w-[210px] flex-col overflow-y-auto rounded-[10px] border border-edge bg-surface py-1 shadow-[0_12px_32px_rgba(0,0,0,.45)]"
      style={pos}
    >
      {items.map((it, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a group may be called like an action, the position is unique
        <div key={n} className={it.separator ? 'mt-1 border-t border-line pt-1' : ''}>
          {it.caption && <div className="px-3 pt-1.5 pb-0.5 text-[11px] font-medium text-muted">{it.caption}</div>}
          <button
            type="button"
            {...(it.checked === undefined ? { role: 'menuitem' } : { role: 'menuitemcheckbox', 'aria-checked': it.checked })}
            disabled={it.disabled}
            className={`flex w-full items-center gap-2 px-3 py-[7px] text-left text-[13px] outline-none hover:bg-white/5 focus-visible:bg-accent/12 disabled:opacity-40 pointer-coarse:py-[11px] ${it.danger ? 'text-bad-fg' : 'text-fg'}`}
            onClick={() => {
              onClose(false)
              it.onSelect()
            }}
          >
            {it.checked !== undefined && (
              <span aria-hidden="true" className="w-3.5 text-accent">
                {it.checked ? '✓' : ''}
              </span>
            )}
            {it.label}
          </button>
        </div>
      ))}
    </div>,
    container ?? document.body,
  )
}
