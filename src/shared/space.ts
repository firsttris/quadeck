// "Where did the space go?": the folders of one file system with their sizes, as rings (like
// Filelight). `du -a` prints every file and folder, children before their folder; TreeBuilder turns
// that into a tree and keeps only what is big enough to matter. sliceTree cuts out the few levels
// the page shows at once. No I/O here.

/** Short keys: a tree has up to some hundred thousand of these, on disk and in memory. */
export interface SpaceNode {
  /** name */
  n: string
  /** bytes on disk, everything below included */
  s: number
  /** children, biggest first; absent for files (and folders without anything inside) */
  c?: SpaceNode[]
  /** children too small to list: bytes and how many */
  r?: [bytes: number, count: number]
}

/** Never listed on their own. */
const SMALL = 1024 * 1024
/** A child with this share of its folder is kept even when it is small on the scale of the disk. */
const FOLDER_SHARE = 0.02

interface Pending {
  kept: SpaceNode[]
  restBytes: number
  restCount: number
}

export class TreeBuilder {
  /** Per depth: the children seen so far of the folder that is not finished yet. */
  private pending: (Pending | undefined)[] = []
  private readonly prefix: string
  private readonly threshold: number
  root?: SpaceNode
  /** Files and folders so far, and the bytes in them. */
  entries = 0
  bytes = 0

  /** used: bytes used on the file system; decides from which size an entry is worth keeping. */
  constructor(
    private readonly base: string,
    used: number,
  ) {
    this.prefix = base === '/' ? '/' : `${base}/`
    this.threshold = Math.max(SMALL, used / 200_000)
  }

  /** One record of `du -a -k`: "<KiB>\t<path>". Anything else (part of a name with a line break) is ignored. */
  add(record: string) {
    const tab = record.indexOf('\t')
    const size = tab > 0 ? Number(record.slice(0, tab)) * 1024 : Number.NaN
    if (!Number.isFinite(size)) return
    const path = record.slice(tab + 1)
    const isRoot = path === this.base
    if (!isRoot && !path.startsWith(this.prefix)) return
    const parts = isRoot ? [] : path.slice(this.prefix.length).split('/')
    const depth = parts.length
    const inside = this.pending[depth + 1]
    this.pending[depth + 1] = undefined
    this.entries++
    this.bytes += size - (inside ? inside.restBytes + inside.kept.reduce((a, x) => a + x.s, 0) : 0)
    const node: SpaceNode = { n: isRoot ? this.base : parts[depth - 1]!, s: size }
    if (inside) this.finish(node, inside)
    if (isRoot) {
      this.root = node
      return
    }
    this.pending[depth] ??= { kept: [], restBytes: 0, restCount: 0 }
    const p = this.pending[depth]!
    if (size >= SMALL) p.kept.push(node)
    else {
      p.restBytes += size
      p.restCount++
    }
  }

  private finish(node: SpaceNode, p: Pending) {
    const min = Math.min(this.threshold, Math.max(SMALL, node.s * FOLDER_SHARE))
    const kept: SpaceNode[] = []
    for (const c of p.kept) {
      if (c.s >= min) kept.push(c)
      else {
        p.restBytes += c.s
        p.restCount++
      }
    }
    node.c = kept.sort((a, b) => b.s - a.s)
    if (p.restCount) node.r = [p.restBytes, p.restCount]
  }
}

/** Rings around the middle. */
export const RINGS = 4
/** Narrower than this share of the circle: not drawn on its own. */
const MIN_SHARE = 0.004
/** Entries of the open folder in the list. */
const LIST_MAX = 200

/** The folder at `path` below the scanned mount; the deepest one still known when it is not there. */
export function findNode(root: SpaceNode, path: string): { node: SpaceNode; path: string } {
  const mount = root.n
  let node = root
  let at = mount
  if (path === mount || !path.startsWith(mount === '/' ? '/' : `${mount}/`)) return { node, path: at }
  for (const part of path.slice(mount.length).split('/').filter(Boolean)) {
    const next = node.c?.find((c) => c.n === part)
    if (!next?.c) break
    node = next
    at = at === '/' ? `/${part}` : `${at}/${part}`
  }
  return { node, path: at }
}

/** The open folder with the levels the rings show; the rest of each folder is summed up. */
export function sliceTree(node: SpaceNode, rings = RINGS): SpaceNode {
  const min = node.s * MIN_SHARE
  const cut = (n: SpaceNode, depth: number): SpaceNode => {
    // an empty list still says "folder"
    if (!n.c || depth >= rings) return { n: n.n, s: n.s, ...(n.c ? { c: [] } : {}) }
    const shown = depth === 0 ? n.c.slice(0, LIST_MAX) : n.c.filter((c) => c.s >= min)
    let [bytes, count] = n.r ?? [0, 0]
    for (const c of n.c.slice(shown.length)) {
      bytes += c.s
      count++
    }
    return { n: n.n, s: n.s, c: shown.map((c) => cut(c, depth + 1)), ...(count ? { r: [bytes, count] as [number, number] } : {}) }
  }
  return cut(node, 0)
}

export interface Arc {
  node: SpaceNode
  /** Names from the open folder down to this entry. */
  path: string[]
  ring: number
  /** Share of the circle, 0..1. */
  from: number
  to: number
  /** Index of the entry in the open folder this one is in (its color). */
  top: number
}

/** Where every entry sits in the rings; entries too narrow to see are left out (a gap at the end of their folder). */
export function layoutArcs(root: SpaceNode, rings = RINGS): Arc[] {
  const out: Arc[] = []
  if (!root.s) return out
  const walk = (n: SpaceNode, ring: number, start: number, path: string[], top: number) => {
    if (ring >= rings) return
    let at = start
    for (const [i, c] of (n.c ?? []).entries()) {
      const share = c.s / root.s
      const arc: Arc = { node: c, path: [...path, c.n], ring, from: at, to: at + share, top: ring === 0 ? i : top }
      at += share
      if (share < MIN_SHARE) continue
      out.push(arc)
      walk(c, ring + 1, arc.from, arc.path, arc.top)
    }
  }
  walk(root, 0, 0, [], 0)
  return out
}

/** SVG path of a ring segment, clockwise from the top. */
export function arcPath(cx: number, cy: number, inner: number, outer: number, from: number, to: number): string {
  // a full circle has the same start and end: SVG would draw nothing
  const end = Math.min(to, from + 0.9999)
  const p = (r: number, t: number) => `${(cx + r * Math.sin(t * 2 * Math.PI)).toFixed(2)} ${(cy - r * Math.cos(t * 2 * Math.PI)).toFixed(2)}`
  const large = end - from > 0.5 ? 1 : 0
  return `M${p(outer, from)}A${outer} ${outer} 0 ${large} 1 ${p(outer, end)}L${p(inner, end)}A${inner} ${inner} 0 ${large} 0 ${p(inner, from)}Z`
}

export interface SpaceScan {
  /** When it finished. */
  at: number
  durationMs: number
  entries: number
  /** From statfs, when the scan finished. */
  used: number
  size: number
  fstype: string
  /** Folders that could not be read. */
  unreadable: number
}

export interface SpaceState {
  mount: string
  running?: { startedAt: number; entries: number; bytes: number; used: number }
  /** Why the last scan ended without a result. */
  error?: string
  /** The last finished scan with the open folder. */
  scan?: SpaceScan
  path?: string
  tree?: SpaceNode
  /** Areas of the file explorer (for the link to a folder there). */
  roots: string[]
}

// ---------- mounts ----------

export interface MountEntry {
  /** major:minor, the same for all subvolumes of a btrfs */
  dev: string
  /** The folder of the file system that is mounted. */
  root: string
  mount: string
  fstype: string
  source: string
}

const unescapeOctal = (s: string) => s.replace(/\\([0-7]{3})/g, (_, o: string) => String.fromCharCode(Number.parseInt(o, 8)))

/** /proc/self/mountinfo; of several mounts on the same folder only the visible (last) one. */
export function parseMountinfo(text: string): MountEntry[] {
  const out = new Map<string, MountEntry>()
  for (const line of text.split('\n')) {
    const [left, right] = line.split(' - ')
    if (!left || !right) continue
    const f = left.split(' ')
    const [fstype, source] = right.split(' ')
    if (!f[4] || !fstype || !source) continue
    const mount = unescapeOctal(f[4])
    out.delete(mount)
    out.set(mount, { dev: f[2]!, root: unescapeOctal(f[3]!), mount, fstype, source: unescapeOctal(source) })
  }
  return [...out.values()]
}

const inside = (path: string, dir: string) => path === dir || path.startsWith(dir === '/' ? '/' : `${dir}/`)
const join = (dir: string, rest: string) => (rest ? (dir === '/' ? rest : `${dir}${rest}`) : dir)

/**
 * Mount points below `target` that a scan must leave out: other file systems, and folders of the
 * same one that are counted already where they really are (bind mounts, a btrfs mounted twice).
 * Subvolumes mounted at their own place (/home on @home) belong to the disk and stay in.
 */
export function mountsToSkip(mounts: MountEntry[], target: MountEntry): string[] {
  const below = mounts.filter((x) => x.mount !== target.mount && inside(x.mount, target.mount)).sort((a, b) => a.mount.length - b.mount.length)
  const others: string[] = []
  for (const x of below) if (x.dev !== target.dev && !others.some((s) => inside(x.mount, s))) others.push(x.mount)
  // the largest part of the file system first: /home (@home) counts, not a folder of it bound to /srv
  let same = below.filter((x) => x.dev === target.dev && !others.some((s) => inside(x.mount, s))).sort((a, b) => a.root.length - b.root.length)
  for (;;) {
    const included = [target]
    const twice: string[] = []
    for (const x of same) {
      const counted = included.some((i) => {
        if (inside(x.root, i.root)) return join(i.mount, i.root === '/' ? (x.root === '/' ? '' : x.root) : x.root.slice(i.root.length)) !== x.mount
        return inside(i.root, x.root)
      })
      if (counted) twice.push(x.mount)
      else included.push(x)
    }
    // what is mounted inside a folder left out is not scanned there, so it must not stand in for another place
    const reached = same.filter((x) => !twice.some((s) => s !== x.mount && inside(x.mount, s)))
    if (reached.length === same.length) return [...others, ...twice]
    same = reached
  }
}

/** Folders of snapshot tools: the same data again and again, `du` would count it every time. */
export const SNAPSHOT_DIRS = ['.snapshots', 'timeshift-btrfs']

/** GNU du matches --exclude as a shell pattern. */
const literal = (path: string) => path.replace(/[\\*?[\]]/g, '\\$&')

/** `gnu`: BusyBox du has neither -0 nor --exclude and stays on one file system with -x. */
export function duArgv(target: MountEntry, mounts: MountEntry[], gnu: boolean): string[] {
  if (!gnu) return ['du', '-a', '-k', '-x', target.mount]
  const btrfs = target.fstype === 'btrfs'
  // -x would also leave out btrfs subvolumes (each has its own device number), so there the mounts are named
  const skip = mountsToSkip(mounts, target).filter((p) => btrfs || mounts.some((x) => x.mount === p && x.dev === target.dev))
  return ['du', '-a', '-k', '-0', ...(btrfs ? SNAPSHOT_DIRS.map((d) => `--exclude=${d}`) : ['-x']), ...skip.map((p) => `--exclude=${literal(p)}`), '--', target.mount]
}
