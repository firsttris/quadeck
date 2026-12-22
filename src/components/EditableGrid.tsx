import { type CSSProperties, type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type Compactor, GridLayout, getCompactor, type Layout, type LayoutItem } from 'react-grid-layout'
import { makeRoom } from '~/lib/make-room'
import type { GridItem } from '~/shared/layout'

/** Default position for one item; h undefined = automatic height (measured from the content). */
export interface DefaultItem {
  i: string
  x: number
  y: number
  w: number
  h?: number
  minW?: number
  minH?: number
  maxW?: number
  maxH?: number
  /** At least as tall as the content, also with a smaller saved height (no inner scrollbar): it can be pulled taller, and wider from the corner or the right edge. */
  autoHeight?: boolean
  /** An icon: it has one size, so there is no handle to pull. */
  fixedSize?: boolean
}

export interface GridSpec {
  /** From which width on, or what a width and the column of the grid around this one (0: none) lead to. */
  breakpoints: Record<string, number> | ((width: number, column: number) => string)
  cols: Record<string, number>
  rowHeight: number
  margin: [number, number]
  /** Default layout for a breakpoint, for the items currently shown (in order). An item without a default is not shown there. */
  defaults: (bp: string, cols: number) => DefaultItem[]
}

// The click that ends a drag must not count as a click on the item.
let lastGestureAt = 0
export const recentlyDragged = () => Date.now() - lastGestureAt < 400

const COMPACT = getCompactor('vertical')
const OVERLAP = getCompactor('vertical', true)

/** While an item is dragged: the others make room for it, seen from how everything lay when it was picked up. */
const dragCompactor = (start: Layout, id: string): Compactor => ({
  type: 'vertical',
  allowOverlap: true, // only the dragged item is moved, the rest is up to makeRoom
  compact: (layout, cols) => {
    const at = layout.find((l) => l.i === id)
    return at ? makeRoom(start, id, at, cols) : COMPACT.compact(layout, cols)
  },
})

// Heights measured on earlier visits, so a page that is opened again has its final layout at once.
// Only filled in the browser.
const heights = new Map<string, number>()

const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect

/**
 * The width of the grid, 0 before it is known. It is read before the first paint, so the server's
 * version only shows until the page is hydrated and never when an app is closed.
 */
function useWidth() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, column: 0 })
  useBeforePaint(() => {
    const el = containerRef.current!
    const read = () => {
      const width = el.offsetWidth
      if (!width) return
      const around = el.parentElement?.closest<HTMLElement>('[data-cols]')
      const column = around ? (around.offsetWidth + Number(around.dataset.gap)) / Number(around.dataset.cols) : 0
      setSize((s) => (s.width === width && s.column === column ? s : { width, column }))
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ...size, containerRef }
}

const rowsFor = (px: number, rowHeight: number, gap: number) => Math.max(1, Math.ceil((px + gap) / (rowHeight + gap)))

/** `auto`: its height comes from the content. `fits`: it never gets lower than its content (autoHeight). */
type GridEntry = LayoutItem & { auto: boolean; fits?: boolean }

/**
 * Merges saved positions with the defaults: saved items keep x/y/w/h (h = 0:
 * automatic height); items without a saved position keep their default slot
 * but go below the saved ones, where vertical compaction pulls them up.
 */
export function mergeLayout(defaults: DefaultItem[], saved: GridItem[] | undefined, measured: Record<string, number>, spec: Pick<GridSpec, 'rowHeight' | 'margin'>): GridEntry[] {
  const byId = new Map((saved ?? []).map((s) => [s.i, s]))
  const offset = saved?.length ? 1000 : 0
  return defaults.map((d) => {
    const s = byId.get(d.i)
    const autoDefault = d.h === undefined
    const autoH = Math.max(measured[d.i] !== undefined ? rowsFor(measured[d.i]!, spec.rowHeight, spec.margin[1]) : (d.minH ?? 4), d.minH ?? 1)
    const auto = d.autoHeight ? !s || s.h <= autoH : s ? s.h === 0 && autoDefault : autoDefault
    // Saved heights below the minimum (older layouts, cards that grew) are raised.
    const h = Math.max(auto ? autoH : s?.h || d.h || 1, d.minH ?? 1)
    const base = s ? { x: s.x, y: s.y, w: s.w } : { x: d.x, y: d.y + offset, w: d.w }
    // autoHeight: not lower than the content. The edge handle stays for cards taller than the screen.
    const pinned = d.autoHeight ? { minH: autoH, fits: true, resizeHandles: ['e' as const, 'se' as const] } : { minH: d.minH, maxH: d.maxH }
    return { i: d.i, ...base, h, minW: d.minW, maxW: d.maxW, ...pinned, ...(d.fixedSize && { isResizable: false }), auto }
  })
}

function currentBreakpoint(breakpoints: GridSpec['breakpoints'], width: number, column: number) {
  if (typeof breakpoints === 'function') return breakpoints(width, column)
  return Object.entries(breakpoints)
    .sort((a, b) => b[1] - a[1])
    .find(([, min]) => width >= min)![0]
}

/** What a grid can tell and do from outside: where a point on the screen is, and what lies where. */
export interface GridHandle {
  breakpoint: string
  /** The grid as it is shown now, in the form it is saved (automatic heights as h = 0). */
  items: () => GridItem[]
  cellAt: (clientX: number, clientY: number) => { x: number; y: number }
}

export interface EditableGridProps {
  /** Filled with the grid's handle while it is on the page. */
  gridRef?: RefObject<GridHandle | null>
  /** Items that may be laid over others while they are dragged, so these don't move out from under them (an app onto a group). */
  overlaps?: (id: string) => boolean
  spec: GridSpec
  items: { i: string; node: ReactNode }[]
  saved: Record<string, GridItem[]>
  editing: boolean
  /** Persist the layout of one breakpoint (auto-height items carry h = 0). */
  onSave: (bp: string, items: GridItem[]) => void
  /** CSS selector of the drag handle (cards); without it the whole item drags (tiles). */
  handle?: string
  className?: string
  /** Breakpoint used for the server render before the width is known. */
  ssrBreakpoint: string
  /** Wider breakpoints that styles.css (.ssr-grid) can tell apart by the screen before that. */
  ssrWide?: readonly string[]
  /** Class of a grid item (e.g. the card frame). */
  itemClassName?: (id: string) => string
  /** data- attributes of a grid item. */
  itemData?: (id: string) => Record<`data-${string}`, string> | undefined
  /** Measure content for automatic heights (cards); tiles have fixed sizes. */
  measureItems?: boolean
  /** Height an item with autoHeight will have at a width: known at once while it is resized, before it can be measured. */
  heightAt?: (id: string, width: number, column: number, breakpoint: string) => number | undefined
  /** Extra controls per item in edit mode (drag handle, hide button). */
  renderChrome?: (id: string) => ReactNode
  /** While an item is dragged (pointer event), e.g. to find a drop target outside this grid. */
  onItemDrag?: (id: string, e: Event) => void
  /** Drag ended; true: the item went somewhere outside this grid, its position here is not saved. */
  onItemDrop?: (id: string, e: Event) => boolean
}

/**
 * react-grid-layout with per-breakpoint persistence and automatic heights.
 * Before mount (SSR) the same layout is rendered as a CSS grid, so the page
 * does not jump when the grid takes over.
 */
export function EditableGrid({
  gridRef,
  overlaps,
  spec,
  items,
  saved,
  editing,
  onSave,
  handle,
  className,
  ssrBreakpoint,
  ssrWide = [],
  itemClassName,
  itemData,
  measureItems = true,
  heightAt,
  renderChrome,
  onItemDrag,
  onItemDrop,
}: EditableGridProps) {
  const { width, column, containerRef } = useWidth()
  const mounted = width > 0
  // Nothing glides into place while the page is being built, only what is moved later.
  const [still, setStill] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setStill(false), 1000)
    return () => clearTimeout(t)
  }, [])
  const [measured, setMeasured] = useState<Record<string, number>>(() => Object.fromEntries(heights))
  const observer = useRef<ResizeObserver | null>(null)
  const resized = useRef(new Set<string>())
  /** The rows the content of the item that is being resized needs. */
  const needed = useRef<number>(undefined)
  /** Whether it had the height of its content when the pull began: while it is narrow, a pulled height can be too low and look automatic. */
  const wasAuto = useRef(false)
  // Dragging out of the grid (onItemDrop): it keeps its height, so what comes below (the drop
  // targets) stays where it is while tiles inside make room for the dragged one.
  const [frozen, setFrozen] = useState<{ rows: number; height: number }>()

  const [dragging, setDragging] = useState<Compactor>()

  useEffect(() => () => observer.current?.disconnect(), [])

  const measure = useCallback(
    (id: string) => (el: HTMLDivElement | null) => {
      if (!el || typeof ResizeObserver === 'undefined') return
      observer.current ??= new ResizeObserver((entries) => {
        setMeasured((prev) => {
          let next = prev
          for (const e of entries) {
            if (!e.target.isConnected) continue // removed content reports 0
            const gid = (e.target as HTMLElement).dataset.gridId!
            const h = Math.ceil((e.target as HTMLElement).offsetHeight)
            heights.set(gid, h)
            if (prev[gid] !== h) next = { ...next, [gid]: h }
          }
          return next
        })
      })
      el.dataset.gridId = id
      observer.current.observe(el)
    },
    [],
  )

  const ids = items.map((it) => it.i).join('\n')
  // biome-ignore lint/correctness/useExhaustiveDependencies: ids stand for the item list, which is a new array on every render
  const layouts = useMemo(() => {
    const out: Record<string, GridEntry[]> = {}
    for (const [bp, cols] of Object.entries(spec.cols)) out[bp] = mergeLayout(spec.defaults(bp, cols), saved[bp], measured, spec)
    return out
  }, [ids, saved, measured, spec])

  const bp = mounted ? currentBreakpoint(spec.breakpoints, width, column) : ssrBreakpoint

  // The library's responsive grid switches its breakpoint a render later than its children change, which
  // never settles when a breakpoint has items of its own. So it only gets the one that is shown.
  const gridConfig = useMemo(
    () => ({ cols: spec.cols[bp]!, rowHeight: spec.rowHeight, margin: spec.margin, containerPadding: [0, 0] as [number, number], maxRows: frozen?.rows ?? Number.POSITIVE_INFINITY }),
    [spec, bp, frozen],
  )

  const shown = useRef<Layout | null>(null)
  if (gridRef)
    gridRef.current = {
      breakpoint: bp,
      items: () => {
        const auto = new Set(layouts[bp]!.filter((l) => l.auto).map((l) => l.i))
        return (shown.current ?? layouts[bp]!).map((l) => ({ i: l.i, x: l.x, y: l.y, w: l.w, h: auto.has(l.i) ? 0 : l.h }))
      },
      cellAt: (clientX, clientY) => {
        const r = containerRef.current!.getBoundingClientRect()
        const cols = spec.cols[bp]!
        const cell = (px: number, size: number, gap: number) => Math.max(0, Math.floor(px / (size + gap)))
        return {
          x: Math.min(cols - 1, cell(clientX - r.left, (r.width - spec.margin[0] * (cols - 1)) / cols, spec.margin[0])),
          y: cell(clientY - r.top, spec.rowHeight, spec.margin[1]),
        }
      },
    }

  const persist = (layout: Layout, tight?: string) => {
    const auto = new Map(layouts[bp]!.map((l) => [l.i, l.auto]))
    onSave(
      bp,
      layout.map((l) => ({ i: l.i, x: l.x, y: l.y, w: l.w, h: l.i === tight || (auto.get(l.i) && !resized.current.has(l.i)) ? 0 : l.h })),
    )
    resized.current.clear()
  }

  // A group goes from cell to cell while it is resized, and is never lower than its apps need at that
  // width (styles.css, .resizing): the library alone would keep the old limit until the pointer is up.
  // Pulled only sideways, one that has the height of its content keeps doing so.
  const followHeight = (_l: Layout, old: LayoutItem | null, item: LayoutItem | null, placeholder: LayoutItem | null, _e: Event, handle?: HTMLElement | null) => {
    const node = handle?.closest<HTMLElement>('.react-grid-item')
    if (!item || !node) return
    const step = (width + spec.margin[0]) / spec.cols[bp]!
    const px = Math.round(step * item.w - spec.margin[0])
    const height = heightAt?.(item.i, px, step, bp)
    if (height === undefined) return
    const content = rowsFor(height, spec.rowHeight, spec.margin[1])
    const sideways = item.h === old?.h && wasAuto.current
    const h = sideways ? content : Math.max(content, item.h)
    needed.current = content
    for (const it of [item, placeholder]) if (it) Object.assign(it, { h, minH: 1 })
    node.style.setProperty('--resize-w', `${px}px`)
    node.style.setProperty('--resize-h', `${h * (spec.rowHeight + spec.margin[1]) - spec.margin[1]}px`)
  }

  const fixed = new Set((layouts[bp] ?? []).filter((l) => !l.auto && !l.fits).map((l) => l.i))
  const here = new Set(layouts[bp]!.map((l) => l.i))
  const children = items
    .filter((it) => here.has(it.i))
    .map((it) => (
      <div key={it.i} className={`grid-item ${itemClassName?.(it.i) ?? ''} ${editing ? 'editing' : ''}`} data-testid={`grid-item-${it.i}`} {...itemData?.(it.i)}>
        {editing && renderChrome?.(it.i)}
        {/* the key keeps the content (and what it has loaded) when the controls of edit mode come and go */}
        {measureItems ? (
          <div key="content" className="grid-item-scroll">
            <div ref={measure(it.i)} className={fixed.has(it.i) ? 'h-full' : undefined}>
              {it.node}
            </div>
          </div>
        ) : (
          it.node
        )}
      </div>
    ))

  if (!mounted) {
    // Server render / first paint: same geometry as a CSS grid (stacked on phones).
    const lay = layouts[ssrBreakpoint] ?? []
    const style: Record<string, string | number> = { '--cols': spec.cols[ssrBreakpoint]!, '--row': `${spec.rowHeight}px`, '--gap': `${spec.margin[1]}px`, '--gap-x': `${spec.margin[0]}px` }
    for (const b of ssrWide) style[`--cols-${b}`] = spec.cols[b]!
    // the place on every wide screen; styles.css picks the one that fits
    const cells = (id: string) => {
      const at = (b: string) => layouts[b]!.find((x) => x.i === id)!
      const cell = (l: LayoutItem) => ({ column: `${l.x + 1} / span ${l.w}`, row: `${l.y + 1} / span ${l.h}` })
      const own = cell(at(ssrBreakpoint))
      const { x, y, w } = at(ssrBreakpoint)
      const css: Record<string, string | number> = { '--column': own.column, '--place': own.row, '--w': w, '--order': y * 100 + x }
      for (const b of ssrWide) {
        const { column, row } = cell(at(b))
        css[`--column-${b}`] = column
        css[`--place-${b}`] = row
        css[`--w-${b}`] = at(b).w
      }
      return css as CSSProperties
    }
    return (
      <div ref={containerRef} className={`ssr-grid ${ssrWide.length ? 'wide' : ''} ${className ?? ''}`} style={style as CSSProperties}>
        {items.map((it) => {
          if (!lay.some((x) => x.i === it.i)) return null
          return (
            <div key={it.i} className={`grid-item ${itemClassName?.(it.i) ?? ''}`} style={cells(it.i)}>
              {it.node}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className={`${className ?? ''} ${still && !editing ? 'still' : ''}`}
      data-breakpoint={bp}
      data-cols={spec.cols[bp]}
      data-gap={spec.margin[0]}
      style={frozen ? { height: frozen.height } : undefined}
    >
      <GridLayout
        width={width}
        layout={layouts[bp]!}
        gridConfig={gridConfig}
        // allowMobileScroll: a touch still ends in a click; what can be dragged has touch-action: none instead
        dragConfig={{ enabled: editing, allowMobileScroll: true, handle, cancel: '.no-drag', threshold: 4 }}
        compactor={dragging ?? COMPACT}
        onLayoutChange={(l: Layout) => {
          shown.current = l
        }}
        onDragStart={(l: Layout, _old: LayoutItem | null, item: LayoutItem | null) => {
          if (item) setDragging(overlaps?.(item.i) ? OVERLAP : dragCompactor(l, item.i))
          if (!overlaps && onItemDrop) setFrozen({ rows: Math.max(1, ...l.map((x) => x.y + x.h)), height: containerRef.current?.offsetHeight ?? 0 })
        }}
        resizeConfig={{ enabled: editing, handles: ['se'] }}
        onResizeStart={(l: Layout, old: LayoutItem | null, item: LayoutItem | null, placeholder: LayoutItem | null, e: Event, handle?: HTMLElement | null) => {
          wasAuto.current = !!layouts[bp]!.find((x) => x.i === item?.i)?.auto
          followHeight(l, old, item, placeholder, e, handle)
        }}
        onResize={followHeight}
        onResizeStop={(l: Layout, _old: LayoutItem | null, item: LayoutItem | null) => {
          // A resized item keeps its height from now on (no longer automatic), unless it is the one its content needs.
          if (item) resized.current.add(item.i)
          const tight = item && item.h === needed.current ? item.i : undefined
          needed.current = undefined
          lastGestureAt = Date.now()
          persist(l, tight)
        }}
        onDrag={onItemDrag ? (_l: Layout, _old: LayoutItem | null, item: LayoutItem | null, _p: LayoutItem | null, e: Event) => item && onItemDrag(item.i, e) : undefined}
        onDragStop={(l: Layout, _old: LayoutItem | null, item: LayoutItem | null, _p: LayoutItem | null, e: Event) => {
          lastGestureAt = Date.now()
          setFrozen(undefined)
          setDragging(undefined)
          if (item && onItemDrop?.(item.i, e)) return
          persist(l)
        }}
      >
        {children}
      </GridLayout>
    </div>
  )
}
