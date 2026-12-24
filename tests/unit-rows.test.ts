import { describe, expect, it } from 'vitest'
import { buildRows, findRow, found, matches, nextSort, rowName, rowSlug, sortRows } from '~/lib/unit-rows'
import type { Container, Unit } from '~/shared/types'
import { healthcheckContainerId, unitLabel, withHealthchecks, withQuadletFiles } from '~/shared/units'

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

  it('finds rows by name, image or file, all words at once', () => {
    const names = (q: string) => rows.filter((r) => found(r, q)).map(rowName)
    expect(names('')).toHaveLength(rows.length)
    expect(names('JELLY')).toEqual(['jellyfin'])
    expect(names('media .network')).toEqual(['media-network'])
    expect(names('img')).toEqual(['jellyfin', 'scratch', 'crashed'])
    expect(names('jelly smb')).toEqual([])
  })

  it('sorts by a column, rows without a value last, and back to problems first', () => {
    const list = buildRows([unit('a.service', { memory: 5 }), unit('b.service'), unit('c.service', { memory: 9 }), unit('z.service', { active: 'failed' })], [])
    const names = (s: Parameters<typeof sortRows>[1]) => sortRows(list, s, () => '').map(rowName)
    expect(names(undefined)).toEqual(['z', 'a', 'b', 'c'])
    const first = nextSort(undefined, 'ram')
    expect(names(first)).toEqual(['c', 'a', 'b', 'z'])
    const second = nextSort(first, 'ram')
    expect(names(second)).toEqual(['a', 'c', 'b', 'z'])
    expect(nextSort(second, 'ram')).toBeUndefined()
    expect(nextSort(first, 'name')).toEqual({ key: 'name', desc: false })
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

  it('lists a failed socket or timer among the problems, in the row of the service it starts', () => {
    const r = buildRows(
      [
        unit('sshd.service', { active: 'inactive', sub: 'dead' }),
        unit('sshd.socket', { kind: 'socket', active: 'failed', sub: 'failed', result: 'service-start-limit-hit', socket: { listen: ['[::]:22 (Stream)'], triggers: 'sshd.service' } }),
        unit('backup.service', { active: 'inactive', sub: 'dead' }),
        unit('backup.timer', { kind: 'timer', active: 'failed', sub: 'failed', result: 'resources', timer: { unit: 'backup.service' } }),
      ],
      [],
    )
    expect(r.filter((x) => matches(x, 'failed')).map((x) => x.key)).toEqual(['sshd.service', 'backup.service'])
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

describe('Podman healthcheck units', () => {
  const id = '4502f966e0bb57455ec3b01ff9f6c9ada935bc716ded590d343ac314dba97a2e'
  const hc = `${id}-3a76ca29c5899a15`
  const desc = `[systemd-run] /usr/bin/podman healthcheck run ${id}`
  const units = [
    unit(`${hc}.service`, { description: desc, active: 'failed', sub: 'failed', type: 'oneshot' }),
    unit(`${hc}.timer`, { description: desc, kind: 'timer', timer: { unit: `${hc}.service` } }),
    unit('smb.service'),
  ]
  const plex = ct('plex', { id, unit: 'plex.service' })

  it('reads the container ID from the name, else from the description', () => {
    expect(healthcheckContainerId(units[0]!)).toBe(id)
    expect(healthcheckContainerId(units[1]!)).toBe(id)
    expect(healthcheckContainerId(unit('run-r1234.service', { description: '[systemd-run] /usr/bin/podman healthcheck run 4502f966e0bb' }))).toBe('4502f966e0bb')
    expect(healthcheckContainerId(units[2]!)).toBeUndefined()
    expect(healthcheckContainerId(unit(`${id}.service`))).toBeUndefined()
  })

  it('names them after their container, in rows and labels', () => {
    const out = withHealthchecks(units, [plex, ct('other')])
    expect(out.map((u) => u.healthcheck?.container)).toEqual(['plex', 'plex', undefined])
    expect(out[2]).toBe(units[2])
    expect(unitLabel(out[0]!)).toBe('plex (Healthcheck)')
    const rows = buildRows(out, [plex])
    // the timer belongs to its service's row; the address keeps the unit name
    const row = rows.find((r) => r.unit?.name === `${hc}.service`)!
    expect(row.timer?.name).toBe(`${hc}.timer`)
    expect(rowName(row)).toBe('plex (Healthcheck)')
    expect(rowSlug(row)).toBe(hc)
  })

  it('keeps the raw name when the container is gone', () => {
    const out = withHealthchecks(units, [ct('other')])
    expect(out.every((u) => !u.healthcheck)).toBe(true)
    expect(unitLabel(out[0]!)).toBe(`${hc}.service`)
    expect(withHealthchecks(units, [])).toBe(units)
  })
})
