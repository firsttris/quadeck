import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { StartCell } from '~/components/ServiceParts'
import { buildUnit, parseShow } from '~/server/collectors/systemd'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => () => {} }))
vi.mock('~/components/Actions', () => ({ useActions: () => ({}) }))
vi.mock('~/components/Toast', () => ({ useToast: () => () => {} }))
vi.mock('~/components/Unlock', () => ({ useGuardedApi: () => async () => undefined }))

/** What "Start" says for a service with this timer (`systemctl show` properties of the timer). */
const start = (props: Record<string, string>) => {
  const listed = (name: string) => ({ name, description: name, load: 'loaded', active: 'active', sub: 'waiting' })
  const unit = buildUnit(listed('snapper-boot.service'), { UnitFileState: 'static' })
  const timer = buildUnit(listed('snapper-boot.timer'), { Unit: 'snapper-boot.service', ...props })
  return renderToStaticMarkup(createElement(StartCell, { row: { key: unit.name, unit, timer }, readonly: false })).replace(/<[^>]+>/g, '')
}

describe('StartCell: a timer without a calendar', () => {
  it('runs at intervals with OnUnitActiveSec or OnUnitInactiveSec', () => {
    expect(start({ TimersMonotonic: '{ OnUnitInactiveUSec=30s ; next_elapse=0 }' })).toBe('regelmäßig')
    expect(start({ TimersMonotonic: '{ OnBootUSec=15min ; next_elapse=0 } { OnUnitActiveUSec=1d ; next_elapse=0 }' })).toBe('regelmäßig')
  })

  it('sees every trigger: systemctl show prints one TimersMonotonic line for each', () => {
    const lines = ['TimersMonotonic={ OnUnitActiveUSec=1d ; next_elapse=0 }', 'TimersMonotonic={ OnBootUSec=15min ; next_elapse=0 }']
    for (const order of [lines, [...lines].reverse()]) expect(start(parseShow(['Id=systemd-tmpfiles-clean.timer', ...order].join('\n'))[0]!)).toBe('regelmäßig')
  })

  it('does not claim intervals when it only runs once after the boot', () => {
    expect(start({ TimersMonotonic: '{ OnBootUSec=1min ; next_elapse=0 }' })).toBe('snapper-boot.timer')
  })
})
