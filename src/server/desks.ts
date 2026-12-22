// The desktops of the start page and which block lies on which (one setting).

import { randomBytes } from 'node:crypto'
import { m } from '~/paraglide/messages'
import { DESK_NAME_MAX, DESKS_MAX, type Desk, type Desks, MAIN_DESK } from '~/shared/desks'
import { msg } from '~/shared/i18n'
import { HttpError } from './auth'
import { BLOCK_ID } from './block-id'
import { getSetting, setSetting } from './settings'

const KEY = 'dashboard.desks'
const BLOCKS_MAX = 1000

export function getDesks(): Desks {
  const s = getSetting<Partial<Desks>>(KEY)
  return { desks: s?.desks?.length ? s.desks : [{ id: MAIN_DESK, name: '' }], onDesk: s?.onDesk ?? {} }
}

function parseName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.trim() : ''
  if (!name || name.length > DESK_NAME_MAX) throw new HttpError(400, msg(m.layout_error_deskName, { max: DESK_NAME_MAX }))
  return name
}

function known({ desks }: Desks, id: unknown): Desk {
  const desk = desks.find((d) => d.id === id)
  if (!desk) throw new HttpError(404, msg(m.layout_error_deskMissing))
  return desk
}

export function addDesk(name: unknown): Desk {
  const s = getDesks()
  if (s.desks.length >= DESKS_MAX) throw new HttpError(409, msg(m.layout_error_tooManyDesks, { max: DESKS_MAX }))
  const desk = { id: `d${randomBytes(5).toString('hex')}`, name: parseName(name) }
  setSetting(KEY, { ...s, desks: [...s.desks, desk] })
  return desk
}

export function renameDesk(id: unknown, raw: unknown) {
  const s = getDesks()
  const desk = known(s, id)
  const name = parseName(raw)
  setSetting(KEY, { ...s, desks: s.desks.map((d) => (d === desk ? { ...d, name } : d)) })
}

/** What lay on it goes back to the first one. */
export function removeDesk(id: unknown) {
  const s = getDesks()
  const desk = known(s, id)
  if (desk.id === MAIN_DESK) throw new HttpError(400, msg(m.layout_error_deskFirst))
  setSetting(KEY, { desks: s.desks.filter((d) => d !== desk), onDesk: Object.fromEntries(Object.entries(s.onDesk).filter(([, at]) => at !== desk.id)) })
}

export function moveToDesk(ids: unknown, to: unknown) {
  const s = getDesks()
  const desk = known(s, to)
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string' && BLOCK_ID.test(id))) throw new HttpError(400, msg(m.layout_error_invalidId))
  const onDesk = new Map(Object.entries(s.onDesk))
  for (const id of ids) {
    if (desk.id === MAIN_DESK) onDesk.delete(id)
    else onDesk.set(id, desk.id)
  }
  if (onDesk.size > BLOCKS_MAX) throw new HttpError(400, msg(m.layout_error_invalidEntries))
  setSetting(KEY, { ...s, onDesk: Object.fromEntries(onDesk) })
}

/** A block got another id (a renamed group; one that is there already keeps its desktop) or is gone (`to` undefined). */
export function renameOnDesk(from: string, to?: string) {
  const s = getDesks()
  const { [from]: at, ...onDesk } = s.onDesk
  if (!at) return
  if (to) onDesk[to] ??= at
  setSetting(KEY, { ...s, onDesk })
}
