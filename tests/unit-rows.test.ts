import { describe, expect, it } from 'vitest'
import { buildRows, findRow, matches, rowSlug } from '~/lib/unit-rows'
import type { Container, Unit } from '~/shared/types'
import { withQuadletFiles } from '~/shared/units'

const unit = (name: string, o: Partial<Unit> = {}): Unit => ({ name, description: name, load: 'loaded', active: 'active', sub: 'running', kind: 'service', ...o })
const ct = (name: string, o: Partial<Container> = {}): Container => ({
  id: name,
  name,
  image: 'img',
  state: 'running',
  status: 'Up',
  labels: {},
  ports: [],
  networks: [],
  aliases: [],
  ips: [],
  cpuHistory: [],
  ...o,
})

describe('unit rows', () => {
  const units = [
    unit('jellyfin.service', { kind: 'quadlet', quadlet: { file: 'jellyfin.container', type: 'container' } }),
    unit('media-network.service', { kind: 'quadlet', quadlet: { file: 'media.network', type: 'network' }, sub: 'exited' }),
    unit('smb.service'),
    unit('backup.timer', { kind: 'timer' }),
    unit('broken.service', { active: 'failed', sub: 'failed' }),
  ]
  const containers = [ct('jellyfin', { unit: 'jellyfin.service', cpu: 3 }), ct('scratch'), ct('crashed', { state: 'exited', status: 'Exited (1) 2 minutes ago' })]
  const rows = buildRows(units, containers)

  it('merges containers into their unit and adds unit-less containers', () => {
    expect(rows).toHaveLength(7)
    expect(rows.find((r) => r.key === 'jellyfin.service')!.container?.name).toBe('jellyfin')
    expect(rows.filter((r) => !r.unit).map((r) => r.container!.name)).toEqual(['scratch', 'crashed'])
  })

  it('filters', () => {
    const names = (f: Parameters<typeof matches>[1]) => rows.filter((r) => matches(r, f)).map((r) => r.unit?.name ?? r.container!.name)
    // Podman's part: containers and every unit a Quadlet file generates
    expect(names('container')).toEqual(['jellyfin.service', 'media-network.service', 'scratch', 'crashed'])
    expect(names('service')).toEqual(['smb.service', 'broken.service'])
    expect(names('timer')).toEqual(['backup.timer'])
    expect(names('failed')).toEqual(['broken.service', 'crashed'])
    expect(names('all')).toHaveLength(7)
  })

  it('puts a timer or socket into the row of the service it starts', () => {
    const r = buildRows(
      [
        unit('backup.service', { type: 'oneshot', active: 'inactive', sub: 'dead' }),
        unit('backup.timer', { kind: 'timer', timer: { unit: 'backup.service', calendar: '*-*-* 03:00:00' } }),
        unit('sshd.service'),
        unit('sshd.socket', { kind: 'socket', socket: { listen: ['[::]:22 (Stream)'], triggers: 'sshd.service' } }),
        unit('lonely.timer', { kind: 'timer', timer: { unit: 'gone.service' } }),
      ],
      [],
    )
    expect(r.map((x) => x.key)).toEqual(['backup.service', 'sshd.service', 'lonely.timer'])
    expect(r[0]!.timer?.name).toBe('backup.timer')
    expect(r[1]!.socket?.name).toBe('sshd.socket')
    expect(r.filter((x) => matches(x, 'timer')).map((x) => x.key)).toEqual(['backup.service', 'lonely.timer'])
    expect(r.filter((x) => matches(x, 'service')).map((x) => x.key)).toEqual(['backup.service', 'sshd.service'])
  })

  it('finds a row by its page address', () => {
    expect(findRow(rows, 'jellyfin')?.key).toBe('jellyfin.service')
    expect(findRow(rows, 'backup.timer')?.key).toBe('backup.timer')
    expect(findRow(rows, 'scratch')?.key).toBe('ct:scratch')
    expect(rows.map(rowSlug)).toContain('media-network')
    expect(findRow(rows, 'nope')).toBeUndefined()
  })

  it('shows a container whose unit systemd does not list as its own row', () => {
    const r = buildRows([], [ct('orphan', { unit: 'gone.service' })])
    expect(r).toEqual([{ key: 'ct:orphan', container: expect.objectContaining({ name: 'orphan' }) }])
  })
})

describe('withQuadletFiles', () => {
  const files = [
    { name: 'jellyfin.container', type: 'container', unit: 'jellyfin.service' },
    { name: 'media/arr.container', type: 'container', unit: 'arr.service' },
    { name: 'immich.network', type: 'network', unit: 'immich-network.service' },
  ]

  it('keeps a row for a Quadlet systemd unloaded (no autostart, stopped), stopped and without autostart', () => {
    const units = [unit('jellyfin.service', { kind: 'quadlet', quadlet: { file: 'jellyfin.container', type: 'container', boot: true } })]
    const out = withQuadletFiles(units, files)
    expect(out.map((u) => u.name)).toEqual(['jellyfin.service', 'arr.service', 'immich-network.service'])
    expect(out[1]).toMatchObject({ active: 'inactive', sub: 'dead', kind: 'quadlet', quadlet: { file: 'media/arr.container', type: 'container', boot: false } })
    expect(out[0]).toBe(units[0]) // what systemd lists is kept as it is
  })

  it('changes nothing when systemd lists every Quadlet', () => {
    const units = files.map((f) => unit(f.unit))
    expect(withQuadletFiles(units, files)).toBe(units)
  })
})
