import { execFileSync } from 'node:child_process'
import { linkSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type DuRun, type SpaceHost, SpaceScanner, SystemSpaceHost } from '~/server/files/space'
import { arcPath, duArgv, findNode, layoutArcs, type MountEntry, mountsToSkip, parseMountinfo, sliceTree, TreeBuilder } from '~/shared/space'

const MIB = 1024
const build = (records: string[], used = 0, base = '/mnt') => {
  const t = new TreeBuilder(base, used)
  for (const r of records) t.add(r)
  return t
}

describe('TreeBuilder', () => {
  const t = build([
    `${8 * MIB}\t/mnt/a/x/big`,
    `${8 * MIB + 4}\t/mnt/a/x`,
    `${3 * MIB}\t/mnt/a/y.bin`,
    '4\t/mnt/a/tiny',
    'half a name after a line break',
    `${11 * MIB + 12}\t/mnt/a`,
    `${20 * MIB}\t/mnt/b.iso`,
    `${31 * MIB + 16}\t/mnt`,
  ])
  it('nests what du prints, biggest first, and sums up what is small', () => {
    expect(t.root).toMatchObject({ n: '/mnt', s: (31 * MIB + 16) * 1024 })
    expect(t.root!.c!.map((c) => c.n)).toEqual(['b.iso', 'a'])
    const a = t.root!.c![1]!
    expect(a.c!.map((c) => c.n)).toEqual(['x', 'y.bin'])
    expect(a.r).toEqual([4096, 1])
    // files have no children, folders do
    expect(a.c![1]!.c).toBeUndefined()
  })
  it('counts every byte once for the progress', () => {
    expect(t.bytes).toBe(t.root!.s)
    expect(t.entries).toBe(7)
  })
  it('drops what is small on a big disk, but not what matters in its folder', () => {
    // threshold on this disk: 50 MB
    const r = build([`${2 * MIB}\t/mnt/small/f`, `${2 * MIB}\t/mnt/small`, `${900 * MIB}\t/mnt/dir/a`, `${2 * MIB}\t/mnt/dir/b`, `${902 * MIB}\t/mnt/dir`, `${904 * MIB}\t/mnt`], 1e13).root!
    expect(r.c!.map((c) => c.n)).toEqual(['dir'])
    expect(r.r).toEqual([2 * MIB * 1024, 1])
    expect(r.c![0]!.r).toEqual([2 * MIB * 1024, 1])
  })
  it('works for the root file system', () => {
    const r = build([`${5 * MIB}\t/var/log`, `${5 * MIB}\t/var`, `${5 * MIB}\t/`], 0, '/').root!
    expect(r.c![0]).toMatchObject({ n: 'var', c: [{ n: 'log' }] })
    expect(findNode(r, '/var')).toMatchObject({ path: '/var', node: { n: 'var' } })
  })
})

describe('what the page gets', () => {
  const root = {
    n: '/mnt',
    s: 1000,
    c: [
      { n: 'a', s: 990, c: [{ n: 'b', s: 989, c: [{ n: 'f', s: 989 }] }] },
      { n: 'z', s: 2 },
    ],
    r: [8, 3] as [number, number],
  }
  it('finds a folder, or the deepest one that is still there', () => {
    expect(findNode(root, '/mnt/a/b').path).toBe('/mnt/a/b')
    expect(findNode(root, '/mnt/a/gone/x').path).toBe('/mnt/a')
    // files cannot be opened, other mounts are not looked for
    expect(findNode(root, '/mnt/a/b/f').path).toBe('/mnt/a/b')
    expect(findNode(root, '/mnt2/a').path).toBe('/mnt')
  })
  it('cuts the depth but still says what is a folder', () => {
    expect(sliceTree(root, 2).c![0]!.c![0]).toEqual({ n: 'b', s: 989, c: [] })
    expect(sliceTree(root, 2).r).toEqual([8, 3])
  })
  it('lays the entries out around the circle', () => {
    const arcs = layoutArcs(root)
    expect(arcs.map((a) => [a.path.join('/'), a.ring, a.top])).toEqual([
      ['a', 0, 0],
      ['a/b', 1, 0],
      ['a/b/f', 2, 0],
    ])
    expect(layoutArcs({ n: '/', s: 0, c: [] })).toEqual([])
  })
  it('draws a full ring although start and end are the same', () => {
    expect(arcPath(100, 100, 40, 60, 0, 1)).not.toMatch(/^M100\.00 40\.00A60 60 0 1 1 100\.00 40\.00/)
  })
})

describe('what a scan leaves out', () => {
  const e = (dev: string, root: string, mount: string, fstype = 'btrfs'): MountEntry => ({ dev, root, mount, fstype, source: '/dev/x' })
  const btrfs = [
    e('0:30', '/@', '/'),
    e('0:5', '/', '/proc', 'proc'),
    e('0:30', '/@home', '/home'),
    e('0:30', '/', '/mnt/top'),
    e('0:30', '/@home/tristan/share', '/srv/share'),
    e('8:1', '/', '/mnt/disk [1]', 'ext4'),
    e('8:1', '/x', '/mnt/disk [1]/x', 'ext4'),
  ]
  it('keeps subvolumes at their place, skips other disks and what is counted already', () => {
    expect(mountsToSkip(btrfs, btrfs[0]!).sort()).toEqual(['/mnt/disk [1]', '/mnt/top', '/proc', '/srv/share'])
  })
  it('keeps subvolumes of a top level mounted at /', () => {
    const top = [e('0:30', '/', '/'), e('0:30', '/home', '/home')]
    expect(mountsToSkip(top, top[0]!)).toEqual([])
  })
  it('keeps a subvolume although a folder of it is mounted at a shorter or equally long path', () => {
    const bound = [e('0:30', '/@', '/'), e('0:30', '/@home', '/home'), e('0:30', '/@home/tristan/share', '/srv')]
    expect(mountsToSkip(bound, bound[0]!)).toEqual(['/srv'])
    const same = [bound[0]!, e('0:30', '/@home/tristan/share', '/data'), bound[1]!]
    expect(mountsToSkip(same, same[0]!)).toEqual(['/data'])
  })
  it('names the mounts on btrfs, stays on one file system elsewhere', () => {
    const argv = duArgv(btrfs[0]!, btrfs, true)
    expect(argv).not.toContain('-x')
    expect(argv).toContain('--exclude=.snapshots')
    expect(argv).toContain('--exclude=/mnt/disk \\[1\\]')
    const ext4 = [e('8:1', '/', '/', 'ext4'), e('0:5', '/', '/proc', 'proc'), e('8:1', '/data/a', '/srv/a', 'ext4')]
    expect(duArgv(ext4[0]!, ext4, true)).toEqual(['du', '-a', '-k', '-0', '-x', '--exclude=/srv/a', '--', '/'])
    expect(duArgv(ext4[0]!, ext4, false)).toEqual(['du', '-a', '-k', '-x', '/'])
  })
  it('reads mountinfo: escapes, optional fields, the last mount on a folder', () => {
    const text = '36 35 98:0 /@ /mnt/USB\\040Stick rw,noatime master:1 shared:2 - ext4 /dev/sdb1 rw\n37 35 98:1 / /mnt/a rw - xfs /dev/sdc1 rw\n38 37 98:2 / /mnt/a rw - xfs /dev/sdd1 rw\n'
    expect(parseMountinfo(text)).toEqual([
      { dev: '98:0', root: '/@', mount: '/mnt/USB Stick', fstype: 'ext4', source: '/dev/sdb1' },
      { dev: '98:2', root: '/', mount: '/mnt/a', fstype: 'xfs', source: '/dev/sdd1' },
    ])
  })
})

describe('SpaceScanner', () => {
  const until = async (ok: () => Promise<boolean>) => {
    for (let i = 0; i < 100 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 30))
  }
  const host = (mount: string, du: () => DuRun): SpaceHost => ({
    mounts: () => [{ dev: '8:1', root: '/', mount, fstype: 'ext4', source: '/dev/sda1' }],
    usage: () => ({ used: 0, size: 1e9 }),
    roots: () => ['/mnt'],
    du,
  })

  it('scans a real folder with the real du, excluding a folder, and keeps the result', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'quadeck-space-'))
    mkdirSync(join(dir, 'Ordner mit ä'))
    mkdirSync(join(dir, 'other-mount'))
    writeFileSync(join(dir, 'Ordner mit ä', 'zwei\nZeilen'), Buffer.alloc(3 << 20, 1))
    // a hard link does not use space twice
    linkSync(join(dir, 'Ordner mit ä', 'zwei\nZeilen'), join(dir, 'Ordner mit ä', 'link'))
    writeFileSync(join(dir, 'other-mount', 'x'), Buffer.alloc(5 << 20, 1))
    const system = new SystemSpaceHost()
    const h = host(dir, () => system.du({ dev: '8:1', root: '/', mount: dir, fstype: 'ext4', source: '/dev/sda1' }))
    const mounts = h.mounts()
    system.mounts = () => [...mounts, { dev: '8:1', root: '/elsewhere', mount: join(dir, 'other-mount'), fstype: 'ext4', source: '/dev/sda1' }]
    const state = mkdtempSync(join(tmpdir(), 'quadeck-space-state-'))
    const s = new SpaceScanner(h, state)
    await s.scan(dir)
    await until(async () => !(await s.state(dir, dir)).running)
    const got = await s.state(dir, dir)
    expect(got.error).toBeUndefined()
    expect(got.tree!.c!.map((c) => c.n)).toEqual(['Ordner mit ä'])
    expect(got.tree!.c![0]!.c).toHaveLength(1)
    // for root only, and still there after a restart
    const file = execFileSync('ls', [state]).toString().trim()
    expect(statSync(join(state, file)).mode & 0o777).toBe(0o600)
    expect((await new SpaceScanner(h, state).state(dir, join(dir, 'Ordner mit ä'))).path).toBe(join(dir, 'Ordner mit ä'))
  })

  it('says why a scan failed, and forgets a cancelled one', async () => {
    const state = mkdtempSync(join(tmpdir(), 'quadeck-space-state-'))
    const failed = new SpaceScanner(
      host('/mnt/a', () => ({ chunks: (async function* () {})(), separator: '\0', done: Promise.resolve('du: cannot access: Input/output error\n'), kill() {} })),
      state,
    )
    await failed.scan('/mnt/a')
    await until(async () => !(await failed.state('/mnt/a', '/mnt/a')).running)
    expect((await failed.state('/mnt/a', '/mnt/a')).error).toContain('Input/output error')

    let end = () => {}
    const ended = new Promise<void>((r) => {
      end = r
    })
    const slow = new SpaceScanner(
      host('/mnt/b', () => ({
        chunks: (async function* () {
          await ended
          yield new TextEncoder().encode('4\t/mnt/b\0')
        })(),
        separator: '\0',
        done: Promise.resolve(''),
        kill: end,
      })),
      state,
    )
    await slow.scan('/mnt/b')
    expect((await slow.state('/mnt/b', '/mnt/b')).running).toBeDefined()
    await slow.cancel('/mnt/b')
    await new Promise((r) => setTimeout(r, 50))
    const s = await slow.state('/mnt/b', '/mnt/b')
    expect([s.running, s.error, s.scan]).toEqual([undefined, undefined, undefined])
  })

  it('takes only mounted disks', async () => {
    const s = new SpaceScanner(
      host('/mnt/a', () => {
        throw new Error('not reached')
      }),
      '/nonexistent',
    )
    await expect(s.scan('/mnt/a/folder')).rejects.toMatchObject({ status: 404 })
    expect(s.isOpen('/mnt/a')).toBe(true)
    expect(s.isOpen('/')).toBe(false)
  })
})
