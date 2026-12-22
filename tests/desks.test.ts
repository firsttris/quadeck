import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DESKS_MAX, deskOf, deskOfCookie, MAIN_DESK } from '~/shared/desks'

process.env.QUADECK_DATA_DIR = mkdtempSync(join(tmpdir(), 'quadeck-desks-'))
const layout = await import('~/server/layout')
const { addDesk, moveToDesk, removeDesk, renameDesk } = await import('~/server/desks')

const desks = () => layout.getLayout().desks
const at = (id: string) => deskOf(layout.getLayout(), id)

describe('several desktops', () => {
  it('there is always one; everything is on it until it is moved', () => {
    expect(desks()).toEqual([{ id: MAIN_DESK, name: '' }])
    expect(at('group:Media')).toBe(MAIN_DESK)
  })

  it('a new one gets blocks, a renamed group stays on it', () => {
    const d = addDesk(' Media ')
    expect(d.name).toBe('Media')
    moveToDesk(['group:Media', 'cpu'], d.id)
    expect([at('group:Media'), at('cpu'), at('ram')]).toEqual([d.id, d.id, MAIN_DESK])
    layout.renameGroup('Media', 'Films')
    expect(at('group:Films')).toBe(d.id)
    layout.resetLayout()
    expect(at('group:Films')).toBe(d.id) // a reset is about positions
    moveToDesk(['cpu'], MAIN_DESK)
    expect(at('cpu')).toBe(MAIN_DESK)
    renameDesk(d.id, 'Films')
    renameDesk(MAIN_DESK, 'Home')
    expect(desks()).toEqual([
      { id: MAIN_DESK, name: 'Home' },
      { id: d.id, name: 'Films' },
    ])
  })

  it('a removed one leaves its blocks on the first; the first cannot be removed', () => {
    const d = desks()[1]!
    removeDesk(d.id)
    expect(desks()).toHaveLength(1)
    expect(at('group:Films')).toBe(MAIN_DESK)
    // the id is not given out again with the old blocks on it
    expect(at('group:Films')).not.toBe(addDesk('New').id)
    expect(() => removeDesk(MAIN_DESK)).toThrow()
    expect(() => removeDesk('nope')).toThrow()
  })

  it('a widget that is removed is forgotten', () => {
    const d = desks()[1]!
    const w = layout.addWidget('note', {})
    moveToDesk([w.id], d.id)
    layout.removeWidget(w.id)
    expect(layout.getLayout().onDesk).not.toHaveProperty(w.id)
  })

  it('refuses what makes no sense', () => {
    expect(() => moveToDesk(['cpu'], 'nope')).toThrow()
    expect(() => moveToDesk(['a b'], MAIN_DESK)).toThrow()
    expect(() => moveToDesk('cpu', MAIN_DESK)).toThrow()
    expect(() => addDesk('')).toThrow()
    expect(() => addDesk('x'.repeat(41))).toThrow()
    while (desks().length < DESKS_MAX) addDesk('x')
    expect(() => addDesk('x')).toThrow()
  })

  it('the browser remembers which one was open', () => {
    const list = [
      { id: MAIN_DESK, name: '' },
      { id: 'dabc', name: 'x' },
    ]
    expect(deskOfCookie('a=b; quadeck_desk=dabc; c=d', list)).toBe('dabc')
    for (const c of [null, '', 'quadeck_desk=gone', 'xquadeck_desk=dabc']) expect(deskOfCookie(c, list)).toBe(MAIN_DESK)
  })
})
