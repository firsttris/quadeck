import { useEffect, useRef } from 'react'
import { m } from '~/paraglide/messages'
import { DESK_NAME_MAX, DESKS_MAX, type Desk, MAIN_DESK } from '~/shared/desks'
import { BusyButton, useBusy } from './Busy'
import { Glyph } from './Glyph'
import { Modal } from './Modal'
import { useToast } from './Toast'

export const deskName = (d: Desk) => d.name || m.desks_first()

/** The desktop whose name is under the pointer of a drag event. */
export function deskAt(e: Event): string | undefined {
  const p = (e as TouchEvent).changedTouches?.[0] ?? (e as MouseEvent)
  if (typeof p?.clientX !== 'number') return undefined
  for (const el of document.elementsFromPoint(p.clientX, p.clientY)) {
    const desk = el.closest<HTMLElement>('[data-desk]')
    if (desk) return desk.dataset.desk
  }
  return undefined
}

/**
 * The desktops by name, above the dock; with only one it shows just while customizing. Then there is
 * also a + for a new one, a click on the open one renames it, and apps and widgets can be dropped here.
 */
export function DeskBar(props: { desks: Desk[]; current: string; editing: boolean; dropTarget?: string; onOpen: (id: string) => void; onAdd: () => void; onRename: (d: Desk) => void }) {
  const { desks, current, editing } = props
  const nav = useRef<HTMLElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the bar appears with editing, and a new desktop makes it wider
  useEffect(() => {
    // more names than fit: the open one is on the screen
    const name = nav.current?.querySelector<HTMLElement>('[aria-current]')
    if (name) nav.current!.scrollLeft = name.offsetLeft - (nav.current!.clientWidth - name.offsetWidth) / 2
  }, [current, desks.length, editing])
  if (desks.length < 2 && !editing) return null
  return (
    <nav ref={nav} className="deskbar glass" aria-label={m.desks_label()}>
      {desks.map((d) => (
        <button
          key={d.id}
          type="button"
          data-desk={d.id}
          className={`deskname ${props.dropTarget === d.id ? 'droptarget' : ''}`}
          aria-current={d.id === current ? 'true' : undefined}
          title={editing && d.id === current ? m.desks_rename() : undefined}
          onClick={() => (d.id !== current ? props.onOpen(d.id) : editing && props.onRename(d))}
        >
          <span className="truncate">{deskName(d)}</span>
        </button>
      ))}
      {editing && desks.length < DESKS_MAX && (
        <button type="button" className="deskname" onClick={props.onAdd} aria-label={m.desks_add()} title={m.desks_add()}>
          <Glyph name="plus" size={13} strokeWidth={2.4} />
        </button>
      )}
    </nav>
  )
}

/** Name of a new desktop or another one for `desk`, which can also be deleted here. */
export function DeskDialog({ desk, onClose, onSubmit, onRemove }: { desk: Desk | 'new' | null; onClose: () => void; onSubmit: (name: string) => Promise<void>; onRemove: (d: Desk) => Promise<void> }) {
  const say = useToast()
  const { run, busy } = useBusy<'save' | 'remove'>()
  const old = desk === 'new' ? null : desk
  const act = (key: 'save' | 'remove', fn: () => Promise<void>) =>
    run(key, async () => {
      try {
        await fn()
        onClose()
      } catch (e) {
        say((e as Error).message, 'bad')
      }
    })
  return (
    <Modal open={!!desk} onClose={onClose} title={old ? m.desks_rename() : m.desks_add()} busy={!!busy}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const name = String(new FormData(e.currentTarget).get('name')).trim()
          if (name) void act('save', () => onSubmit(name))
        }}
      >
        <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
          {m.common_name()}
          <input key={old?.id} name="name" required maxLength={DESK_NAME_MAX} className="field" defaultValue={old ? deskName(old) : ''} placeholder={m.desks_placeholder()} autoFocus />
        </label>
        {old && old.id !== MAIN_DESK && <p className="m-0 text-[13px] text-muted">{m.desks_removeHint()}</p>}
        <div className="flex justify-end gap-2">
          {old && old.id !== MAIN_DESK && (
            <BusyButton className="btn danger mr-auto" busy={busy === 'remove'} busyLabel={m.common_deleting()} onClick={() => void act('remove', () => onRemove(old))}>
              {m.desks_remove()}
            </BusyButton>
          )}
          <button type="button" className="btn" disabled={!!busy} onClick={onClose}>
            {m.common_cancel()}
          </button>
          <BusyButton type="submit" className="btn primary" busy={busy === 'save'} busyLabel={m.common_saving()}>
            {m.common_save()}
          </BusyButton>
        </div>
      </form>
    </Modal>
  )
}
