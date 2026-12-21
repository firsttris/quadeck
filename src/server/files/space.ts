// Scans a mounted file system with `du` (idle priority, reading only) and keeps the last result per
// mount point, so the page can walk through it without touching the disk again. Runs where root
// runs (helper), otherwise most of the system disk would be missing.

import { createHash } from 'node:crypto'
import { readFileSync, statfsSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import { duArgv, findNode, type MountEntry, parseMountinfo, type SpaceNode, type SpaceScan, type SpaceState, sliceTree, TreeBuilder } from '~/shared/space'
import { writeFileAtomic } from '../atomic'
import { HttpError } from '../auth'
import { KILL_GRACE_MS } from '../exec'
import { fileRootPaths } from './backend'
import { gnuCoreutils } from './transfer'

export interface SpaceBackend {
  /** Inside the areas of the file explorer, whose folders anyone logged in may list. */
  isOpen(mount: string): boolean
  state(mount: string, path: string): Promise<SpaceState>
  /** Starts a scan; one that runs already goes on. */
  scan(mount: string): Promise<void>
  cancel(mount: string): Promise<void>
}

/** What a source of `du` records needs: they arrive in pieces, `kill` ends it early. */
export interface DuRun {
  chunks: AsyncIterable<Uint8Array>
  separator: '\0' | '\n'
  /** Resolves with stderr once it has ended. */
  done: Promise<string>
  kill(): void
}

export interface SpaceHost {
  mounts(): MountEntry[]
  usage(mount: string): { used: number; size: number }
  roots(): string[]
  du(target: MountEntry): DuRun
}

interface Stored {
  scan: SpaceScan
  root: SpaceNode
}

interface Running {
  run: DuRun
  tree: TreeBuilder
  startedAt: number
  used: number
}

/** Something hangs (a dying disk, a network mount): give up. */
const MAX_MS = 12 * 3600_000

export class SpaceScanner implements SpaceBackend {
  private running = new Map<string, Running>()
  private errors = new Map<string, string>()
  /** Only the result looked at last stays in memory. */
  private cache?: { mount: string; stored: Stored }

  constructor(
    private host: SpaceHost,
    private dir: string,
  ) {}

  isOpen(mount: string) {
    return this.host.roots().some((r) => mount === r || mount.startsWith(`${r}/`))
  }

  private target(mount: string): MountEntry {
    const t = this.host.mounts().find((x) => x.mount === mount && x.source.startsWith('/dev/'))
    if (!t) throw new HttpError(404, msg(m.space_error_notMounted, { mount }))
    return t
  }

  private file(mount: string) {
    return join(this.dir, `${createHash('sha256').update(mount).digest('hex').slice(0, 24)}.json.gz`)
  }

  private load(mount: string): Stored | undefined {
    if (this.cache?.mount === mount) return this.cache.stored
    try {
      const stored = JSON.parse(gunzipSync(readFileSync(this.file(mount))).toString('utf8')) as Stored
      this.cache = { mount, stored }
      return stored
    } catch {
      return undefined // not scanned yet
    }
  }

  async state(mount: string, path: string): Promise<SpaceState> {
    this.target(mount)
    const r = this.running.get(mount)
    const stored = this.load(mount)
    const at = stored && findNode(stored.root, path)
    const error = this.errors.get(mount)
    return {
      mount,
      roots: this.host.roots(),
      ...(r ? { running: { startedAt: r.startedAt, entries: r.tree.entries, bytes: r.tree.bytes, used: r.used } } : {}),
      ...(error ? { error } : {}),
      ...(stored && at ? { scan: stored.scan, path: at.path, tree: sliceTree(at.node) } : {}),
    }
  }

  async scan(mount: string) {
    const target = this.target(mount)
    if (this.running.has(mount)) return
    const { used } = this.host.usage(mount)
    const r: Running = { run: this.host.du(target), tree: new TreeBuilder(mount, used), startedAt: Date.now(), used }
    this.running.set(mount, r)
    this.errors.delete(mount)
    void this.follow(target, r)
  }

  async cancel(mount: string) {
    const r = this.running.get(mount)
    this.running.delete(mount)
    r?.run.kill()
  }

  private async follow(target: MountEntry, r: Running) {
    const { mount, fstype } = target
    const timer = setTimeout(() => r.run.kill(), MAX_MS)
    try {
      const decoder = new TextDecoder()
      let rest = ''
      for await (const chunk of r.run.chunks) {
        const records = (rest + decoder.decode(chunk, { stream: true })).split(r.run.separator)
        rest = records.pop()!
        for (const x of records) r.tree.add(x)
      }
      const stderr = (await r.run.done).split('\n').filter(Boolean)
      if (this.running.get(mount) !== r) return // cancelled
      // du ends with the mount point itself; without it, it was stopped or never started
      if (!r.tree.root) throw new Error(msg(m.space_error_failed, { message: stderr.at(-1) ?? 'du' }))
      const scan: SpaceScan = {
        at: Date.now(),
        durationMs: Date.now() - r.startedAt,
        entries: r.tree.entries,
        ...this.host.usage(mount),
        fstype,
        // files that vanished meanwhile are normal
        unreadable: stderr.filter((l) => !/No such file or directory/.test(l)).length,
      }
      const stored = { scan, root: r.tree.root }
      this.cache = { mount, stored }
      // names of all bigger files: for root only
      writeFileAtomic(this.file(mount), gzipSync(JSON.stringify(stored)), { mode: 0o600, mkdir: 0o700 })
    } catch (e) {
      if (this.running.get(mount) === r) this.errors.set(mount, (e as Error).message)
    } finally {
      clearTimeout(timer)
      if (this.running.get(mount) === r) this.running.delete(mount)
    }
  }
}

export class SystemSpaceHost implements SpaceHost {
  mounts() {
    return parseMountinfo(readFileSync('/proc/self/mountinfo', 'utf8'))
  }

  usage(mount: string) {
    const s = statfsSync(mount)
    return { used: (s.blocks - s.bfree) * s.bsize, size: s.blocks * s.bsize }
  }

  roots() {
    return fileRootPaths()
  }

  du(target: MountEntry): DuRun {
    const gnu = gnuCoreutils()
    // only when nobody else needs the disk or the CPU
    const idle = [...(Bun.which('nice') ? ['nice', '-n', '19'] : []), ...(Bun.which('ionice') ? ['ionice', '-c', '3'] : [])]
    const proc = Bun.spawn([...idle, ...duArgv(target, this.mounts(), gnu)], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore', cwd: '/', env: { ...process.env, LC_ALL: 'C' } })
    const stderr = new Response(proc.stderr).text()
    return {
      chunks: proc.stdout,
      separator: gnu ? '\0' : '\n',
      done: proc.exited.then(() => stderr),
      kill: () => {
        proc.kill()
        const t = setTimeout(() => proc.kill('SIGKILL'), KILL_GRACE_MS)
        void proc.exited.then(() => clearTimeout(t))
      },
    }
  }
}

export const spaceDir = () => join(process.env.STATE_DIRECTORY?.split(':')[0] || '/var/lib/quadeck-helper', 'space')

// ---------- demo ----------

type Demo = { [name: string]: number | Demo }

/** Turns a tree of sizes (GB) into the records `du` prints. */
function demoRecords(path: string, d: Demo, out: string[]): number {
  let kib = 4
  for (const [name, v] of Object.entries(d)) {
    const p = path === '/' ? `/${name}` : `${path}/${name}`
    if (typeof v === 'number') {
      const size = Math.round((v * 1e9) / 1024)
      out.push(`${size}\t${p}`)
      kib += size
    } else kib += demoRecords(p, v, out)
  }
  out.push(`${kib}\t${path}`)
  return kib
}

/** The file systems of the demo (fixtures/demo/disks.json) with made-up folders. */
export class FixtureSpaceHost implements SpaceHost {
  private disks: { path: string; mount: string; fstype: string; size: number; used: number }[]
  private trees: Record<string, Demo>

  constructor(fixtureDir: string) {
    this.disks = JSON.parse(readFileSync(join(fixtureDir, 'disks.json'), 'utf8'))
    this.trees = JSON.parse(readFileSync(join(fixtureDir, 'space.json'), 'utf8'))
  }

  mounts() {
    return this.disks.map((d, i) => ({ dev: `8:${i}`, root: '/', mount: d.mount, fstype: d.fstype, source: d.path }))
  }

  usage(mount: string) {
    const d = this.disks.find((x) => x.mount === mount)!
    return { used: d.used, size: d.size }
  }

  roots() {
    return ['/mnt/disk1', '/mnt/disk2', '/srv']
  }

  du(target: MountEntry): DuRun {
    const records: string[] = []
    demoRecords(target.mount, this.trees[target.mount] ?? {}, records)
    let stopped = false
    async function* chunks() {
      const step = Math.ceil(records.length / 4)
      for (let i = 0; i < records.length && !stopped; i += step) {
        await Bun.sleep(300)
        yield new TextEncoder().encode(
          records
            .slice(i, i + step)
            .map((r) => `${r}\0`)
            .join(''),
        )
      }
    }
    return {
      chunks: chunks(),
      separator: '\0',
      done: Promise.resolve(''),
      kill: () => {
        stopped = true
      },
    }
  }
}
