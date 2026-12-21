// "Space" on the Disks page: which folders use a disk, as rings to click into (like Filelight) and
// as a list with the same numbers. A scan runs once on demand; walking around reads its result.

import { Link, useNavigate } from '@tanstack/react-router'
import { type PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, api } from '~/lib/api'
import { diskSize, num, pct, relative } from '~/lib/format'
import { useLiveState } from '~/lib/live'
import { m } from '~/paraglide/messages'
import { baseName, joinPath, parentOf } from '~/shared/files'
import { type Arc, arcPath, layoutArcs, type SpaceNode, type SpaceState } from '~/shared/space'
import type { Disk } from '~/shared/types'
import { BusyButton, Spinner, useBusy } from './Busy'
import { Glyph } from './Glyph'
import { useToast } from './Toast'
import { useUnlock } from './Unlock'

/** One color per entry of the open folder, biggest first (see .space-rings); everything after that is grey. */
const COLORS = 8
const colorOf = (i: number) => (i < COLORS ? `var(--space-${i + 1})` : 'var(--color-dim)')
/** Further out: the same color, closer to the background. */
const shade = (arc: Arc) => `color-mix(in oklab, ${colorOf(arc.top)} ${100 - arc.ring * 17}%, var(--color-panel))`

/** Not "0 %" for something that is there. */
const shareOf = (bytes: number, total: number) => (bytes > 0 && bytes / total < 0.01 ? `< ${pct(0.01)}` : pct(bytes / (total || 1)))

const SIZE = 420
const MID = SIZE / 2
const HOLE = 66
const RING = 35

export function DiskSpace({ mount, path }: { mount?: string; path?: string }) {
  const { snapshot } = useLiveState()
  const disks = snapshot?.disks ?? []
  const disk = disks.find((d) => d.mount === mount) ?? disks[0]
  if (!disk) return <p className="m-0 text-muted">{m.space_noDisks()}</p>
  return (
    <>
      <nav aria-label={m.space_filesystems()} className="flex flex-wrap gap-2">
        {disks.map((d) => (
          <Link key={d.mount} to="/disks" search={{ tab: 'space', mount: d.mount }} className="seg" aria-current={d.mount === disk.mount ? 'page' : undefined}>
            <span className="font-mono">{d.mount}</span>
            <span className="text-muted">{d.size ? pct(d.used / d.size) : ''}</span>
          </Link>
        ))}
      </nav>
      <FileSystem key={disk.mount} disk={disk} path={path ?? disk.mount} />
    </>
  )
}

function FileSystem({ disk, path }: { disk: Disk; path: string }) {
  const { mount } = disk
  const say = useToast()
  const unlock = useUnlock()
  const busy = useBusy<'scan' | 'cancel' | 'unlock'>()
  const [state, setState] = useState<SpaceState | null>(null)
  const [error, setError] = useState('')
  const [locked, setLocked] = useState(false)
  const [failures, setFailures] = useState(0)
  const latest = useRef(0)

  const load = useCallback(async () => {
    const id = ++latest.current
    try {
      const s = await api<SpaceState>(`/api/disks/space?${new URLSearchParams({ mount, path })}`, { method: 'GET' })
      if (id !== latest.current) return
      setState(s)
      setError('')
      setLocked(false)
    } catch (e) {
      if (id !== latest.current) return
      if (e instanceof ApiError && e.status === 423) {
        setLocked(true)
        setState(null)
      } else {
        setError((e as Error).message)
        setFailures((n) => n + 1)
      }
    }
  }, [mount, path])
  // unlock.until: locked or unlocked meanwhile
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new unlock state is a reason to ask again
  useEffect(() => {
    void load()
    return () => {
      latest.current++
    }
  }, [load, unlock.until])

  const running = state?.running
  // biome-ignore lint/correctness/useExhaustiveDependencies: after a failed request `running` is the old one, ask again anyway
  useEffect(() => {
    if (!running) return
    const t = setTimeout(() => void load(), 1000)
    return () => clearTimeout(t)
  }, [running, failures, load])

  const act = (action: 'scan' | 'cancel') =>
    busy.run(action, async () => {
      try {
        await api('/api/disks/space', { body: { mount, action } })
      } catch (e) {
        say((e as Error).message, 'bad')
      }
      await load()
    })

  if (locked)
    return (
      <section className="panel flex flex-col items-start gap-3 p-[18px]" aria-label={mount}>
        <p className="m-0 text-[13px] text-fg-2">{m.space_locked()}</p>
        {unlock.mode !== 'readonly' && (
          <BusyButton
            className="btn"
            busy={busy.is('unlock')}
            onClick={() =>
              void busy.run('unlock', async () => {
                if (await unlock.ensure()) await load()
              })
            }
          >
            <Glyph name="unlock" size={14} /> {m.space_unlock()}
          </BusyButton>
        )}
      </section>
    )
  if (error) return <p className="m-0 text-[13px] text-warn-fg">{error}</p>
  if (!state) return <p className="m-0 text-muted">{m.common_loading()}</p>

  const { scan, tree } = state
  return (
    <section className="panel flex flex-col gap-4 p-[18px]" aria-label={mount}>
      <div className="flex flex-wrap items-center gap-3 text-[12px] text-muted">
        <span className="min-w-0 grow" suppressHydrationWarning>
          {scan ? m.space_scannedAt({ when: relative(scan.at), entries: num(scan.entries) }) : m.space_empty()}
        </span>
        {running ? (
          <BusyButton className="btn sm" busy={busy.is('cancel')} onClick={() => void act('cancel')}>
            {m.space_cancel()}
          </BusyButton>
        ) : (
          scan && (
            <BusyButton className="btn sm" busy={busy.is('scan')} onClick={() => void act('scan')}>
              <Glyph name="restart" size={14} /> {m.space_rescan()}
            </BusyButton>
          )
        )}
      </div>
      {running && (
        <div className="flex flex-col gap-1.5" data-testid="space-running">
          <span className="flex items-center gap-2 text-[13px]">
            <Spinner /> {m.space_running({ found: diskSize(running.bytes), used: diskSize(running.used), entries: num(running.entries) })}
          </span>
          <div
            className="h-2 overflow-hidden rounded-[5px] bg-raised"
            role="progressbar"
            aria-label={m.space_progress()}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, Math.round((running.bytes / (running.used || 1)) * 100))}
          >
            <div className="h-full rounded-[5px] bg-accent" style={{ width: `${Math.min(100, (running.bytes / (running.used || 1)) * 100)}%` }} />
          </div>
        </div>
      )}
      {state.error && (
        <p role="alert" className="m-0 text-[13px] text-bad-fg">
          {state.error}
        </p>
      )}
      {!scan && !running && (
        <div className="flex flex-col items-start gap-3">
          <p className="m-0 max-w-[70ch] text-[13px] text-fg-2">{m.space_emptyText({ mount })}</p>
          <BusyButton className="btn primary" busy={busy.is('scan')} onClick={() => void act('scan')}>
            <Glyph name="search" size={14} /> {m.space_scan()}
          </BusyButton>
        </div>
      )}
      {scan && tree && <Explorer mount={mount} path={state.path ?? mount} tree={tree} roots={state.roots} />}
      {scan && tree && (state.path ?? mount) === mount && <Notes total={tree.s} used={scan.used} unreadable={scan.unreadable} />}
    </section>
  )
}

/** Why the folders and the fill level do not add up. */
function Notes({ total, used, unreadable }: { total: number; used: number; unreadable: number }) {
  const diff = used - total
  const worth = Math.abs(diff) > used * 0.02
  if (!worth && !unreadable) return null
  return (
    <div className="flex flex-col gap-1 border-t border-line pt-3 text-[12px] text-muted">
      {worth && <p className="m-0">{diff > 0 ? m.space_unaccounted({ size: diskSize(diff) }) : m.space_more({ size: diskSize(-diff) })}</p>}
      {unreadable > 0 && <p className="m-0">{m.space_unreadable({ n: num(unreadable) })}</p>}
    </div>
  )
}

function Explorer({ mount, path, tree, roots }: { mount: string; path: string; tree: SpaceNode; roots: string[] }) {
  const navigate = useNavigate()
  const [hover, setHover] = useState<number | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the clicked segment is gone without a pointerleave
  useEffect(() => setHover(null), [path])
  const open = (p: string) => void navigate({ to: '/disks', search: { tab: 'space', mount, path: p === mount ? undefined : p } })
  const crumbs = path === mount ? [] : path.slice(mount === '/' ? 1 : mount.length + 1).split('/')
  const browsable = roots.some((r) => path === r || path.startsWith(`${r}/`))
  const children = tree.c ?? []
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <nav aria-label={m.space_path()} className="flex min-w-0 grow flex-wrap items-center gap-1 font-mono text-[13px]">
          <Link to="/disks" search={{ tab: 'space', mount }} className="hover:underline">
            {mount}
          </Link>
          {crumbs.map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: breadcrumbs, the position is the path
            <span key={i} className="flex min-w-0 items-center gap-1">
              {(i > 0 || mount !== '/') && <span className="text-subtle">/</span>}
              <Link to="/disks" search={{ tab: 'space', mount, path: joinPath(mount, crumbs.slice(0, i + 1).join('/')) }} className="break-all hover:underline">
                {c}
              </Link>
            </span>
          ))}
        </nav>
        {browsable && (
          <Link to="/files" search={{ path }} className="btn sm">
            <Glyph name="folder" size={14} /> {m.space_openFiles()}
          </Link>
        )}
      </div>
      <div className="space-rings grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        <Rings path={path} mount={mount} tree={tree} hover={hover} onHover={setHover} onOpen={open} />
        <ul key={path} className="m-0 flex max-h-[460px] list-none flex-col overflow-y-auto p-0" aria-label={m.space_contents()}>
          {children.length === 0 && !tree.r && <li className="py-2 text-[13px] text-muted">{m.space_nothing()}</li>}
          {children.map((c, i) => (
            <li key={c.n} className={`border-b border-line ${hover === i ? 'bg-raised' : ''}`} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              {c.c ? (
                <Link to="/disks" search={{ tab: 'space', mount, path: joinPath(path, c.n) }} className="flex min-h-9 items-center gap-2.5 px-2 text-[13px] text-fg hover:text-accent">
                  <Row node={c} color={colorOf(i)} share={shareOf(c.s, tree.s)} />
                </Link>
              ) : (
                <div className="flex min-h-9 items-center gap-2.5 px-2 text-[13px] text-fg-2">
                  <Row node={c} color={colorOf(i)} share={shareOf(c.s, tree.s)} />
                </div>
              )}
            </li>
          ))}
          {tree.r && (
            <li className="flex min-h-9 items-center gap-2.5 px-2 text-[13px] text-muted">
              <span className="w-[27px] flex-none" />
              <span className="min-w-0 grow">{m.space_rest({ n: num(tree.r[1]) })}</span>
              <span className="tabular-nums">{diskSize(tree.r[0])}</span>
              <span className="w-11 text-right tabular-nums">{shareOf(tree.r[0], tree.s)}</span>
            </li>
          )}
        </ul>
      </div>
    </>
  )
}

function Row({ node, color, share }: { node: SpaceNode; color: string; share: string }) {
  return (
    <>
      <span className="size-[10px] flex-none rounded-[3px]" style={{ background: color }} />
      <Glyph name={node.c ? 'folder' : 'file'} size={15} />
      <span className="min-w-0 grow truncate" title={node.n}>
        {node.n}
      </span>
      <span className="flex-none tabular-nums">{diskSize(node.s)}</span>
      <span className="w-11 flex-none whitespace-nowrap text-right text-muted tabular-nums">{share}</span>
    </>
  )
}

function Rings({
  path,
  mount,
  tree,
  hover,
  onHover,
  onOpen,
}: {
  path: string
  mount: string
  tree: SpaceNode
  hover: number | null
  onHover: (top: number | null) => void
  onOpen: (path: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<{ arc: Arc; x: number; y: number } | null>(null)
  const arcs = useMemo(() => layoutArcs(tree), [tree])
  // biome-ignore lint/correctness/useExhaustiveDependencies: another folder, another picture
  useEffect(() => setTip(null), [tree])
  const point = (arc: Arc, e: PointerEvent) => {
    // a finger has no hover: the tap opens the folder
    if (e.pointerType === 'touch') return
    const r = box.current!.getBoundingClientRect()
    setTip({ arc, x: e.clientX - r.left, y: e.clientY - r.top })
    onHover(arc.top)
  }
  const leave = () => {
    setTip(null)
    onHover(null)
  }
  const up = path === mount ? undefined : parentOf(path)
  const full = (arc: Arc) => joinPath(path, arc.path.join('/'))
  return (
    <div ref={box} className="relative mx-auto w-full max-w-[460px]">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="block w-full" role="img" aria-label={m.space_chart({ path })} data-testid="space-rings">
        {arcs.map((arc) => {
          const inner = HOLE + arc.ring * RING
          return (
            // The list next to it holds the same folders as links, for keyboard and screen reader.
            // biome-ignore lint/a11y/noStaticElementInteractions: see above
            <path
              key={arc.path.join('/')}
              d={arcPath(MID, MID, inner, inner + RING, arc.from, arc.to)}
              fill={shade(arc)}
              stroke="var(--color-panel)"
              strokeWidth={1.5}
              className={arc.node.c ? 'cursor-pointer' : undefined}
              opacity={hover !== null && hover !== arc.top ? 0.45 : 1}
              data-path={full(arc)}
              onPointerMove={(e) => point(arc, e)}
              onPointerLeave={leave}
              onClick={arc.node.c ? () => onOpen(full(arc)) : undefined}
            />
          )
        })}
      </svg>
      <button
        type="button"
        className="absolute top-1/2 left-1/2 flex aspect-square w-[29%] -translate-x-1/2 -translate-y-1/2 cursor-pointer flex-col items-center justify-center rounded-full border-0 bg-transparent p-1 text-fg hover:not-disabled:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default"
        disabled={!up}
        aria-label={up ? `${m.space_up()}: ${up}` : undefined}
        title={up ? m.space_up() : undefined}
        onClick={() => up && onOpen(up)}
      >
        <span className="max-w-full truncate font-mono text-[12px] text-subtle">{path === mount ? mount : baseName(path)}</span>
        <span className="font-cond text-[20px] leading-tight font-semibold whitespace-nowrap tabular-nums">{diskSize(tree.s)}</span>
        {up && <span className="text-[11px] text-muted">↑</span>}
      </button>
      {tip && (
        <div
          className="pointer-events-none absolute z-10 w-max max-w-[260px] rounded-[8px] border border-rim-strong bg-surface px-2.5 py-1.5 text-[12px] shadow-lg"
          style={{ left: tip.x, top: tip.y, transform: `translate(${tip.x > (box.current?.clientWidth ?? 0) / 2 ? 'calc(-100% - 12px)' : '12px'}, 12px)` }}
          data-testid="space-tip"
        >
          <div className="font-mono break-all">{tip.arc.path.join('/')}</div>
          <div className="text-muted tabular-nums">
            {diskSize(tip.arc.node.s)} · {pct(tip.arc.node.s / (tree.s || 1), 1)}
          </div>
        </div>
      )}
    </div>
  )
}
