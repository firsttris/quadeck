import { type CSSProperties, type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { AddLinkDialog } from '~/components/AddLinkDialog'
import { BusyButton } from '~/components/Busy'
import { deskAt } from '~/components/DeskBar'
import { type DefaultItem, EditableGrid, type GridHandle, type GridSpec, mergeLayout, recentlyDragged } from '~/components/EditableGrid'
import { Glyph } from '~/components/Glyph'
import type { MenuItem } from '~/components/Menu'
import { ConfirmDialog, Modal } from '~/components/Modal'
import { ServiceDialog } from '~/components/ServiceDialog'
import { ServiceIcon, ServiceTile } from '~/components/ServiceTile'
import { Dot } from '~/components/Status'
import { useToast } from '~/components/Toast'
import { pickMsg } from '~/i18n'
import { api } from '~/lib/api'
import { closeGaps, GROUP_PADDING, packTiles, seedOrder, shownLayout, TILE_COLS, TILE_GAP, tileBreakpoint } from '~/lib/tile-grid'
import { m } from '~/paraglide/messages'
import { aloneGroup, GROUP_MAX, groupId, isAlone, visibleGroup } from '~/shared/groups'
import type { GridItem, IconSize } from '~/shared/layout'
import type { HiddenService, Service, ServiceGroup } from '~/shared/types'

// The apps on the start page: groups of tiles, folders, and apps that lie on the desktop by
// themselves. Each is one block in the page's grid; what they share (dialogs, dragging, menus) is
// in useApps.

// ---------- tile grid (inside a group) ----------

/** Larger icons make the tiles taller, so the name keeps its room. */
const TILE_ROW: Record<IconSize, number> = { sm: 86, md: 102, lg: 120 }
const TILE_MARGIN: [number, number] = [TILE_GAP, 8]
/** A group above and below its tiles (the classes of TileGroup): top (10), name (20), gap (6) and bottom (6). */
const GROUP_FRAME = 42

/**
 * Default tiles of one group for a breakpoint without a saved layout: in the order of
 * the widest grid the user arranged, packed from the top left.
 */
function flowTiles(items: Service[], cols: number, saved: Record<string, GridItem[]>): DefaultItem[] {
  const order = seedOrder(
    items.map((s) => s.key),
    saved,
  )
  return packTiles(order, cols).map((t) => ({ ...t, fixedSize: true }))
}

/** Tiles had sizes once; an app is one cell now. */
const oneCell = (it: GridItem): GridItem => ({ ...it, w: 1, h: 1 })

/** Tiles of one group on one breakpoint, as the grid shows them: saved positions merged with the defaults. */
export function groupLayout(items: Service[], bp: string, saved: Record<string, GridItem[]>): GridItem[] {
  const ids = new Set(items.map((s) => s.key))
  const cols = TILE_COLS[bp]!
  const own = Object.fromEntries(Object.entries(saved).map(([b, tiles]) => [b, tiles.filter((it) => ids.has(it.i)).map(oneCell)]))
  return shownLayout(mergeLayout(flowTiles(items, cols, own), own[bp], {}, { rowHeight: 1, margin: TILE_MARGIN }), cols)
}

// ---------- groups ----------

export const groupLabel = (name: string) =>
  pickMsg({ Medien: m.overview_groupNames_Medien, Netzwerk: m.overview_groupNames_Netzwerk, 'Produktivit\u00e4t': m.overview_groupNames_Produktivitaet }, name.replace(/^~/, ''))

const pointOf = (e: Event): { clientX: number; clientY: number } | undefined => {
  const p = (e as TouchEvent).changedTouches?.[0] ?? (e as MouseEvent)
  return typeof p?.clientX === 'number' ? p : undefined
}

/** The group under the pointer of a drag event, the dragged tile itself looked through; null: the bare desktop. */
function groupAt(e: Event): string | null | undefined {
  const p = pointOf(e)
  if (!p) return undefined
  for (const el of document.elementsFromPoint(p.clientX, p.clientY)) {
    if (el.closest('.react-draggable-dragging, .react-grid-placeholder')) continue
    const g = el.closest<HTMLElement>('[data-tile-group]')
    if (g) return g.dataset.tileGroup
    if (el.closest('.grid-item.card, .topbar, .dock, .deskbar, .editbar')) return undefined
  }
  return null
}

export interface AppsProps {
  groups: ServiceGroup[]
  /** Ids of the groups that are shown as a folder. */
  folders: string[]
  editing: boolean
  saved: Record<string, GridItem[]>
  onSave: (bp: string, items: GridItem[]) => void
  iconSize: IconSize
  /** The page's grid: an app dropped on the desktop is put where it was let go. */
  page: RefObject<GridHandle | null>
  onPlace: (id: string, at: { x: number; y: number }) => void
  /** New blocks: they go on the desktop that is open, or on `desk`. */
  onNew: (ids: string[], desk?: string) => void
  /** The desktop whose name a dragged app is over. */
  onOverDesk: (desk?: string) => void
  onFolder: (id: string, folder: boolean) => void
  onHideGroup: (id: string) => void
  /** A renamed group keeps its place (the server does the same with what is stored). */
  onRenamed: (from: string, to: string) => void
  /** Apps go into a group under this name; a new one lies where `inPlaceOf` (the id of a block) was. */
  onGrouped: (to: string, inPlaceOf?: string) => void
}

/** What the blocks with apps share: their dialogs, dragging between them, and the menu of each app and group. */
export function useApps({ groups, folders, editing, saved, onSave, iconSize, page, onPlace, onNew, onOverDesk, onFolder, onHideGroup, onRenamed, onGrouped }: AppsProps) {
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Service | null>(null)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [naming, setNaming] = useState<{ keys: string[]; from?: string; inPlaceOf?: string } | null>(null)
  const [openFolder, setOpenFolder] = useState<string | null>(null)
  // the group a dragged app would land in
  const [dropTarget, setDropTarget] = useState<string>()
  const say = useToast()
  const fail = (e: unknown) => say((e as Error).message, 'bad')
  const named = groups.filter((g) => !isAlone(g))
  const groupNames = named.map((g) => visibleGroup(g.name)).filter(Boolean)
  const apps = groups.flatMap((g) => g.items)
  const groupOf = (key: string) => groups.find((g) => g.items.some((s) => s.key === key))
  const move = (moves: { key: string; group: string }[], renamed?: { from: string; to: string }) => api('/api/services/override', { body: { moves, renamed } })

  const moveTo = (s: Service, target: string) => {
    const group = groups.find((g) => g.name === target)
    // two single apps become a new group: which name?
    if (group && isAlone(group)) return setNaming({ keys: [group.items[0]!.key, s.key], inPlaceOf: groupId(group.name) })
    move([{ key: s.key, group: target }])
      .then(() => say(m.overview_services_moved({ name: s.name, group: groupLabel(target) })))
      .catch(fail)
  }
  const toDesktop = (s: Service, at?: { x: number; y: number }, desk?: string) => {
    const group = aloneGroup(s.key)
    onNew([groupId(group)], desk)
    if (at) onPlace(groupId(group), at)
    move([{ key: s.key, group }])
      .then(() => say(m.overview_services_movedOut({ name: s.name })))
      .catch(fail)
  }
  const dissolve = (g: ServiceGroup) => {
    onNew(g.items.map((s) => groupId(aloneGroup(s.key))))
    move(g.items.map((s) => ({ key: s.key, group: aloneGroup(s.key) })))
      .then(() => say(m.overview_groups_dissolved({ name: groupLabel(g.name) })))
      .catch(fail)
  }
  const hide = (s: Service) =>
    api('/api/services/override', { body: { key: s.key, hidden: true, onlyHidden: true } })
      .then(() => say(m.overview_services_hidden({ name: s.name })))
      .catch(fail)
  const edit = (s: Service) => {
    if (!recentlyDragged()) setEditingKey(s.key)
  }

  // ---- dragging ----
  const over = (key: string, e: Event) => {
    onOverDesk(deskAt(e))
    const at = groupAt(e)
    setDropTarget(at && at !== groupOf(key)?.name ? at : undefined)
  }
  /** Where a dragged app was let go; true: somewhere else than where it came from. */
  const drop = (key: string, e: Event) => {
    setDropTarget(undefined)
    onOverDesk(undefined)
    const s = apps.find((x) => x.key === key)
    const from = groupOf(key)
    const desk = deskAt(e)
    if (s && desk) {
      toDesktop(s, undefined, desk)
      return true
    }
    const at = groupAt(e)
    if (!s || !from || at === undefined || at === from.name) return false
    if (at) moveTo(s, at)
    else {
      if (isAlone(from)) return false
      const p = pointOf(e)
      toDesktop(s, p && page.current?.cellAt(p.clientX, p.clientY))
    }
    return true
  }

  // Every arranged breakpoint, every group: the tiles move left and up into the holes, in reading order.
  const canCloseGaps = Object.values(saved).some((items) => items.length > 0)
  const closeAllGaps = () => {
    for (const bp of Object.keys(TILE_COLS)) {
      if (!saved[bp]?.length) continue
      onSave(
        bp,
        groups.flatMap((g) => closeGaps(groupLayout(g.items, bp, saved), TILE_COLS[bp]!)),
      )
    }
    say(m.overview_services_gapsClosed())
  }

  // ---- menus ----
  const appMenu = (s: Service): MenuItem[] => {
    const g = groupOf(s.key)!
    const alone = isAlone(g)
    const targets = named.filter((x) => x !== g).slice(0, 8)
    return [
      { label: m.overview_menu_open(), onSelect: () => window.open(s.url, '_blank', 'noopener,noreferrer') },
      { label: m.overview_menu_edit(), onSelect: () => setEditingKey(s.key) },
      ...[
        ...(alone ? [] : [{ label: m.overview_menu_toDesktop(), onSelect: () => toDesktop(s) }]),
        ...targets.map((t) => ({ label: groupLabel(t.name), onSelect: () => moveTo(s, t.name) })),
        { label: m.overview_menu_newGroup(), onSelect: () => setNaming({ keys: [s.key] }) },
      ].map((it, n) => (n === 0 ? { ...it, separator: true, caption: m.overview_menu_moveTo() } : it)),
      s.manualId !== undefined
        ? { label: m.overview_menu_removeLink(), danger: true, separator: true, onSelect: () => setRemoving(s) }
        : { label: m.overview_menu_hide(), separator: true, onSelect: () => void hide(s) },
    ]
  }
  const groupMenu = (g: ServiceGroup): MenuItem[] => {
    const id = groupId(g.name)
    const folder = folders.includes(id)
    return [
      ...(folder ? [{ label: m.overview_menu_open(), onSelect: () => setOpenFolder(g.name) }] : []),
      { label: m.overview_menu_rename(), onSelect: () => setNaming({ keys: g.items.map((s) => s.key), from: g.name }) },
      { label: m.overview_menu_asFolder(), checked: folder, onSelect: () => onFolder(id, !folder) },
      { label: m.overview_menu_dissolve(), onSelect: () => void dissolve(g) },
      { label: m.overview_menu_hide(), separator: true, onSelect: () => onHideGroup(id) },
    ]
  }
  /** The menu of the app or group an element belongs to. */
  const menuOf = (el: Element): { label: string; items: MenuItem[] } | undefined => {
    const key = el.closest<HTMLElement>('[data-app]')?.dataset.app
    const s = key ? apps.find((x) => x.key === key) : undefined
    if (s) return { label: s.name, items: appMenu(s) }
    const g = groups.find((x) => x.name === el.closest<HTMLElement>('[data-tile-group]')?.dataset.tileGroup)
    return g && !isAlone(g) ? { label: groupLabel(g.name), items: groupMenu(g) } : undefined
  }

  const remove = (s: Service) => (s.manualId !== undefined ? setRemoving(s) : void hide(s))

  // an icon on its own has the row height it would have in a group (styles.css, .lone)
  const lone = { '--tile': `${TILE_ROW[iconSize]}px` } as CSSProperties
  const block = (g: ServiceGroup) => {
    const target = dropTarget === g.name
    if (isAlone(g)) {
      const s = g.items[0]!
      return (
        <div className={`lone h-full rounded-[14px] ${target ? 'droptarget' : ''}`} style={lone} data-tile-group={g.name} data-testid="single-app">
          <ServiceTile s={s} size={iconSize} editing={editing} handle onEdit={() => edit(s)} onRemove={() => remove(s)} />
        </div>
      )
    }
    if (folders.includes(groupId(g.name)))
      return (
        <div className={`lone h-full rounded-[14px] ${target ? 'droptarget' : ''}`} style={lone}>
          <FolderTile group={g} size={iconSize} editing={editing} onOpen={() => !recentlyDragged() && setOpenFolder(g.name)} />
        </div>
      )
    return (
      <TileGroup
        group={g}
        iconSize={iconSize}
        editing={editing}
        saved={saved}
        onSave={onSave}
        onRemove={remove}
        onEdit={edit}
        onRename={() => !recentlyDragged() && setNaming({ keys: g.items.map((s) => s.key), from: g.name })}
        dropTarget={target}
        onItemDrag={over}
        onItemDrop={drop}
      />
    )
  }

  // Looked up live, so the dialogs follow updates.
  const edited = apps.find((s) => s.key === editingKey) ?? null
  const folder = named.find((g) => g.name === openFolder)
  const dialogs = (
    <>
      <Modal open={!!folder} onClose={() => setOpenFolder(null)} title={folder ? groupLabel(folder.name) : ''}>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2" data-testid="folder">
          {folder?.items.map((s) => (
            <div key={s.key} className="h-[120px]">
              <ServiceTile s={s} size="md" editing={editing} onEdit={() => edit(s)} onRemove={() => remove(s)} />
            </div>
          ))}
        </div>
      </Modal>
      <GroupNameDialog
        naming={naming}
        onClose={() => setNaming(null)}
        onSubmit={async (to) => {
          const { keys, from, inPlaceOf } = naming!
          if (from) onRenamed(from, to)
          onGrouped(to, inPlaceOf)
          await move(
            keys.map((key) => ({ key, group: to })),
            from ? { from, to } : undefined,
          )
        }}
      />
      <AddLinkDialog open={adding} onClose={() => setAdding(false)} groups={groupNames} onGrouped={onGrouped} />
      <ServiceDialog service={edited} groups={groupNames} onClose={() => setEditingKey(null)} onGrouped={onGrouped} />
      <ConfirmDialog
        open={!!removing}
        title={m.overview_services_removeTitle({ name: removing?.name ?? '' })}
        body={<p className="m-0">{m.overview_services_removeBody()}</p>}
        confirm={m.common_remove()}
        danger
        busyLabel={m.common_deleting()}
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return
          try {
            await api(`/api/links/${removing.manualId}`, { method: 'DELETE' })
            say(m.overview_services_removed({ name: removing.name }))
          } catch (e) {
            say((e as Error).message, 'bad')
          }
        }}
      />
    </>
  )
  /** How tall a group is at a width: its padding and name, and the rows its apps then have. */
  const groupHeight = (id: string, width: number, column: number) => {
    const g = groups.find((x) => groupId(x.name) === id)
    if (!g || isAlone(g) || folders.includes(id)) return undefined
    const tiles = groupLayout(g.items, tileBreakpoint(width - 2 * GROUP_PADDING, column, iconSize), saved)
    const rows = Math.max(1, ...tiles.map((t) => t.y + t.h))
    return GROUP_FRAME + rows * (TILE_ROW[iconSize] + TILE_MARGIN[1]) - TILE_MARGIN[1]
  }

  return { block, dialogs, menuOf, groupHeight, addLink: () => setAdding(true), canCloseGaps, closeAllGaps, dragOver: over, drop }
}

/** The name of a group: a new one for the given apps, or another one for a whole group. */
function GroupNameDialog({ naming, onClose, onSubmit }: { naming: { keys: string[]; from?: string } | null; onClose: () => void; onSubmit: (name: string) => Promise<void> }) {
  const say = useToast()
  const [busy, setBusy] = useState(false)
  return (
    <Modal open={!!naming} onClose={onClose} title={naming?.from ? m.overview_groups_rename() : m.overview_groups_new()} busy={busy}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          const name = String(new FormData(e.currentTarget).get('name'))
            .replace(/^[~\s]+/, '')
            .trim()
          if (!name || busy) return
          setBusy(true)
          try {
            if (name !== naming?.from) await onSubmit(name)
            onClose()
          } catch (err) {
            say((err as Error).message, 'bad')
          } finally {
            setBusy(false)
          }
        }}
      >
        <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
          {m.common_name()}
          <input name="name" required maxLength={GROUP_MAX} className="field" defaultValue={naming?.from ?? ''} placeholder={m.overview_groups_placeholder()} autoFocus />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            {m.common_cancel()}
          </button>
          <BusyButton type="submit" className="btn primary" busy={busy} busyLabel={m.common_saving()}>
            {m.common_save()}
          </BusyButton>
        </div>
      </form>
    </Modal>
  )
}

/** A group as one icon: the first apps in small, the rest when it is opened. */
function FolderTile({ group, size, editing, onOpen }: { group: ServiceGroup; size: IconSize; editing: boolean; onOpen: () => void }) {
  const name = groupLabel(group.name)
  const problem = group.items.some((s) => s.health === 'bad') ? 'bad' : group.items.some((s) => s.health === 'warn') ? 'warn' : undefined
  return (
    <button
      type="button"
      className={`apptile h-full w-full ${editing ? 'card-handle cursor-grab' : ''}`}
      data-tile-group={group.name}
      data-testid="folder-tile"
      aria-haspopup="dialog"
      aria-label={m.overview_groups_folder({ name, n: group.items.length })}
      onClick={onOpen}
    >
      <span className="relative">
        <span className={`folder ${FOLDER_SIZE[size]}`}>
          {group.items.slice(0, 4).map((s) => (
            <ServiceIcon key={s.key} s={s} size="mini" />
          ))}
        </span>
        {problem && (
          <span className="absolute -right-1 -bottom-1 flex rounded-full border-2 border-panel">
            <Dot tone={problem} label={problem === 'bad' ? m.overview_tile_health_bad() : m.overview_tile_health_warn()} />
          </span>
        )}
      </span>
      <span className="on-wallpaper max-w-full truncate text-[13px] font-medium">{name}</span>
    </button>
  )
}
export const FOLDER_SIZE: Record<IconSize, string> = { sm: 'size-12 rounded-[13px]', md: 'size-16 rounded-[17px]', lg: 'size-20 rounded-[21px]' }

function TileGroup({
  group,
  iconSize,
  editing,
  saved,
  onSave,
  onRemove,
  onEdit,
  onRename,
  dropTarget,
  onItemDrag,
  onItemDrop,
}: {
  group: ServiceGroup
  iconSize: IconSize
  editing: boolean
  saved: Record<string, GridItem[]>
  onSave: (bp: string, items: GridItem[]) => void
  onRemove: (s: Service) => void
  onEdit: (s: Service) => void
  onRename: () => void
  dropTarget: boolean
  onItemDrag?: (key: string, e: Event) => void
  onItemDrop?: (key: string, e: Event) => boolean
}) {
  const keys = group.items.map((s) => s.key).join('\n')
  // Only this group's tiles are relevant for its grid.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keys stand for the group's items, which are new on every update
  const own = useMemo(() => {
    const ids = new Set(group.items.map((s) => s.key))
    return Object.fromEntries(Object.entries(saved).map(([bp, items]) => [bp, items.filter((it) => ids.has(it.i)).map(oneCell)]))
  }, [saved, keys])
  // The saved order seeds breakpoints that have no layout yet; read at merge time, so saving does not rebuild the grid.
  const ownRef = useRef(own)
  ownRef.current = own
  // As many columns as the group covers on the desktop: a wide group gets more tiles per row, not wider ones.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only rebuilt when the tiles or the icon size change
  const spec: GridSpec = useMemo(
    () => ({
      breakpoints: (width, column) => tileBreakpoint(width, column, iconSize),
      cols: TILE_COLS,
      margin: TILE_MARGIN,
      rowHeight: TILE_ROW[iconSize],
      defaults: (_bp, cols) => flowTiles(group.items, cols, ownRef.current),
    }),
    [keys, iconSize],
  )
  return (
    <div
      className={`flex flex-col gap-1.5 rounded-[17px] px-2.5 pt-2.5 pb-1.5 ${dropTarget ? 'droptarget' : ''}`}
      data-tile-group={group.name}
      data-testid="tile-group"
      aria-label={groupLabel(group.name)}
      role="group"
    >
      <h2 className="on-wallpaper m-0 text-[13px] font-semibold" title={group.note}>
        {editing ? (
          <button
            type="button"
            className="card-handle w-full cursor-grab truncate px-1 text-left"
            title={m.overview_edit_dragToMove()}
            aria-label={m.overview_groups_renameNamed({ name: groupLabel(group.name) })}
            onClick={onRename}
          >
            {groupLabel(group.name)}
          </button>
        ) : (
          <span className="block truncate px-1">{groupLabel(group.name)}</span>
        )}
      </h2>
      <EditableGrid
        spec={spec}
        ssrBreakpoint="four"
        className="tiles"
        items={group.items.map((s) => ({
          i: s.key,
          node: <ServiceTile s={s} size={iconSize} editing={editing} onEdit={() => onEdit(s)} onRemove={() => onRemove(s)} />,
        }))}
        saved={own}
        editing={editing}
        onSave={onSave}
        measureItems={false}
        onItemDrag={onItemDrag}
        onItemDrop={onItemDrop}
      />
    </div>
  )
}

/** The hidden apps, each with a button to show it again (edit bar). */
export function HiddenServices({ hidden }: { hidden: HiddenService[] }) {
  const say = useToast()
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {hidden.map((h) => (
        <button
          key={h.key}
          type="button"
          className="seg"
          aria-label={m.overview_edit_showAgain({ name: h.name })}
          onClick={() => api('/api/services/override', { body: { key: h.key, hidden: false, onlyHidden: true } }).catch((e) => say((e as Error).message, 'bad'))}
        >
          <Glyph name="plus" size={12} strokeWidth={2} />
          {h.name}
        </button>
      ))}
    </span>
  )
}

/** "E" toggles edit mode (not while typing or in a dialog). */
export function useEditKey(toggle: () => void) {
  const latest = useRef(toggle)
  latest.current = toggle
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'e' || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable], dialog[open]') || document.querySelector('dialog[open]')) return
      latest.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
