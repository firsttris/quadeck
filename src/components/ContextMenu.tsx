import { useEffect, useRef, useState } from 'react'
import { type MenuItem, MenuPanel, type MenuPosition } from './Menu'

export interface ContextTarget {
  label: string
  items: MenuItem[]
}

const LONG_PRESS_MS = 500
const MOVE_PX = 8

/**
 * Right click, long press on a touch screen, and the menu key: what can be done with the thing under
 * the pointer. `resolve` says what that is; without an answer the browser's own menu comes, and
 * always with Shift, in fields and on links inside a widget.
 */
export function ContextMenu({ resolve }: { resolve: (el: Element) => ContextTarget | undefined }) {
  const [open, setOpen] = useState<(ContextTarget & { x: number; y: number; el: Element }) | null>(null)
  const latest = useRef(resolve)
  latest.current = resolve

  useEffect(() => {
    const show = (el: Element, x: number, y: number) => {
      const target = latest.current(el)
      if (!target?.items.length) return false
      setOpen({ ...target, x, y, el })
      return true
    }
    const onMenu = (e: MouseEvent) => {
      const el = e.target as Element
      if (e.shiftKey || el.closest('input, textarea, select, [role=menu]')) return
      // the menu key has no position: next to what has the focus
      const r = el.getBoundingClientRect()
      const byKey = e.clientX === 0 && e.clientY === 0
      if (show(el, byKey ? r.left + r.width / 2 : e.clientX, byKey ? r.top + r.height / 2 : e.clientY)) e.preventDefault()
    }

    // iOS has no contextmenu event: hold still for half a second
    let timer: ReturnType<typeof setTimeout> | undefined
    let start = { x: 0, y: 0 }
    const cancel = () => clearTimeout(timer)
    const onDown = (e: PointerEvent) => {
      cancel()
      if (e.pointerType !== 'touch' || !e.isPrimary) return
      const el = e.target as Element
      if (el.closest('input, textarea, select, [role=menu]')) return
      start = { x: e.clientX, y: e.clientY }
      timer = setTimeout(() => {
        if (!show(el, start.x, start.y)) return
        // the finger that lifts afterwards must not open the app
        const swallow = (c: Event) => {
          c.preventDefault()
          c.stopPropagation()
        }
        window.addEventListener('click', swallow, { capture: true, once: true })
        // a finger that starts to scroll ends with pointercancel
        const done = () => {
          window.removeEventListener('pointerup', done)
          window.removeEventListener('pointercancel', done)
          setTimeout(() => window.removeEventListener('click', swallow, true), 100)
        }
        window.addEventListener('pointerup', done)
        window.addEventListener('pointercancel', done)
      }, LONG_PRESS_MS)
    }
    const onMove = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_PX) cancel()
    }
    document.addEventListener('contextmenu', onMenu)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerup', cancel)
    document.addEventListener('pointercancel', cancel)
    return () => {
      cancel()
      document.removeEventListener('contextmenu', onMenu)
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', cancel)
      document.removeEventListener('pointercancel', cancel)
    }
  }, [])

  if (!open) return null
  const place = (height: number): MenuPosition => ({
    left: Math.max(8, Math.min(open.x, window.innerWidth - 230)),
    top: Math.max(8, Math.min(open.y, window.innerHeight - height - 8)),
  })
  return (
    <MenuPanel
      key={`${open.x},${open.y},${open.label}`}
      label={open.label}
      items={open.items}
      place={place}
      container={open.el.closest('dialog') ?? undefined}
      onClose={(focus) => {
        setOpen(null)
        if (focus) open.el.closest<HTMLElement>('a, button, [tabindex]')?.focus()
      }}
    />
  )
}
