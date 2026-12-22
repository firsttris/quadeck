import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { rowDetail, useServiceMenu } from '~/components/ServiceParts'
import { buildRows, type Row } from '~/lib/unit-rows'
import type { Unit } from '~/shared/types'

const run = vi.hoisted(() => vi.fn())
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => () => {} }))
vi.mock('~/components/Actions', () => ({ useActions: () => ({ run, busy: null, readonly: false }) }))
vi.mock('~/components/Toast', () => ({ useToast: () => () => {} }))
vi.mock('~/components/Unlock', () => ({ useGuardedApi: () => async () => undefined }))

const unit = (name: string, o: Partial<Unit> = {}): Unit => ({ name, description: name, load: 'loaded', active: 'inactive', sub: 'dead', kind: 'service', ...o })
const [ssh] = buildRows(
  [unit('sshd.service'), unit('sshd.socket', { kind: 'socket', active: 'failed', sub: 'failed', result: 'resources', socket: { listen: ['[::]:22 (Stream)'], triggers: 'sshd.service' } })],
  [],
) as [Row]

let items: ReturnType<typeof useServiceMenu> = []
function Menu() {
  items = useServiceMenu(ssh, () => {})
  return null
}

it('a failed socket: the row of its service says which unit failed and why', () => {
  expect(rowDetail(ssh)).toMatch(/^sshd\.socket: .*Ressourcen/)
})

it('a failed socket: the menu of its service restarts the socket', () => {
  renderToStaticMarkup(createElement(Menu))
  items.find((i) => i.label === 'sshd.socket neu starten')?.onSelect?.()
  expect(run).toHaveBeenCalledWith('restart', { kind: 'unit', name: 'sshd.socket' })
})
