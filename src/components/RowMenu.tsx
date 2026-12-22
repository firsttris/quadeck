import { type ReactNode, useRef, useState } from 'react'
import { type MenuItem, MenuPanel, type MenuPosition } from './Menu'

export type { MenuItem } from './Menu'

/** "⋯" menu for a table row (or a labelled button with `trigger`); see MenuPanel for the keys. */
export function RowMenu({ label, items, trigger, className = 'btn sm !px-2' }: { label: string; items: MenuItem[]; trigger?: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const place = (): MenuPosition | null => {
    const r = button.current?.getBoundingClientRect()
    if (!r) return null
    const up = r.bottom + 260 > window.innerHeight && r.top > 260
    return { right: window.innerWidth - r.right, ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) }
  }
  return (
    <>
      <button ref={button} type="button" className={className} aria-label={trigger ? undefined : label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {trigger ?? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="19" cy="12" r="1.8" />
          </svg>
        )}
      </button>
      {open && (
        <MenuPanel
          label={label}
          items={items}
          place={place}
          opener={button}
          onClose={(focus) => {
            setOpen(false)
            if (focus) button.current?.focus()
          }}
        />
      )}
    </>
  )
}
