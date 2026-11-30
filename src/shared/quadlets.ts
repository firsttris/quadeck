// Quadlet files and Podman settings: types shared by the editor UI, the web
// app and the root helper.

import { m } from '~/paraglide/messages'
import { msg } from './i18n'
import { getValues, type IniEntry, parseIni } from './ini-parse'

export const QUADLET_TYPES = ['container', 'pod', 'network', 'volume', 'kube', 'image', 'build'] as const
export type QuadletType = (typeof QUADLET_TYPES)[number]

/** File name inside the Quadlet directory, optionally one sub-directory deep. */
export const QUADLET_NAME = /^(?:[A-Za-z0-9][A-Za-z0-9_.-]{0,63}\/)?[A-Za-z0-9][A-Za-z0-9_.@-]{0,100}\.(container|pod|network|volume|kube|image|build)$/

export function assertQuadletName(name: string) {
  if (!QUADLET_NAME.test(name) || name.includes('..')) throw new Error(msg(m.quadlets_error_invalidFileName, { name }))
}

export function quadletType(name: string): QuadletType {
  return name.split('.').pop() as QuadletType
}

/** systemd unit Quadlet generates for a file (without ServiceName=). */
export function quadletUnit(name: string): string {
  const base = name
    .split('/')
    .pop()!
    .replace(/\.[^.]+$/, '')
  const t = quadletType(name)
  return t === 'container' || t === 'kube' ? `${base}.service` : `${base}-${t}.service`
}

export interface QuadletFile {
  name: string
  type: QuadletType
  unit: string
  size: number
  mtime: number
}

export interface Diagnostic {
  line?: number
  severity: 'error' | 'warning'
  message: string
}

export interface ValidateResult {
  ok: boolean
  diagnostics: Diagnostic[]
  /** Generated systemd unit (podman-system-generator --dryrun), if available. */
  generated?: string
}

export interface Revision {
  id: string
  date: number
  message: string
}

export type PodmanConfigName = 'containers.conf' | 'registries.conf' | 'storage.conf'
export const EDITABLE_CONFIGS: PodmanConfigName[] = ['containers.conf', 'registries.conf']

export interface PodmanConfigFile {
  name: PodmanConfigName
  path: string
  exists: boolean
  content: string
  editable: boolean
}

export interface PodmanSettings {
  version?: string
  quadletDir: string
  /** git keeps the history of the Quadlet directory. */
  history: boolean
  timer: { exists: boolean; enabled: boolean; active: boolean; calendar: string; custom: boolean; next?: number }
  autoUpdateDefault: { supported: boolean; enabled: boolean; path: string }
  files: PodmanConfigFile[]
}

export interface ComposeResult {
  files: { name: string; content: string }[]
  warnings: string[]
}

/** What else a deleted .container leaves behind, offered for removal in the delete dialog. */
export interface RemovalPlan {
  /** Image= unless it points at an .image/.build file; shared: another Quadlet uses it too. */
  image?: { name: string; shared: boolean }
  /** Named volumes; file: the .volume Quadlet that creates it. Host directories are never in here. */
  volumes: { name: string; file?: string; shared: boolean }[]
  /** Host directories mounted into the container: always kept. */
  binds: string[]
}

/** A .build Quadlet: what it builds, from which Containerfile, and which containers run the image. */
export interface BuildInfo {
  /** ImageTag=: the name the image gets. */
  tag?: string
  /** File= as written, and as an absolute path where it can be worked out. */
  file?: string
  containerfile?: string
  /** SetWorkingDirectory=: the build context. */
  context?: string
  /** Container Quadlets whose Image= is this build (by file name or by its tag). */
  users: { name: string; unit: string }[]
}

const isAbs = (p?: string) => !!p && p.startsWith('/')
const dirOf = (p: string) => p.replace(/\/[^/]*$/, '') || '/'

/** The facts of a .build file; `dir` is the Quadlet directory (relative paths are resolved from there). */
export function buildInfo(name: string, files: { name: string; content: string }[], dir: string): BuildInfo {
  const self = files.find((f) => f.name === name)
  if (!self || quadletType(name) !== 'build') return { users: [] }
  const one = (k: string) => getValues(self.content, 'Build', k).filter(Boolean).at(-1)
  const tag = one('ImageTag')
  const file = one('File')
  const context = one('SetWorkingDirectory')
  const here = dirOf(`${dir}/${name}`)
  // The Containerfile: absolute, or relative to the build context (an absolute path, or "file": next to the .build file).
  const base = isAbs(context) ? context : context === 'file' || !context ? here : undefined
  const containerfile = file ? (isAbs(file) ? file : base && !/^https?:/.test(file) ? `${base}/${file.replace(/^\.\//, '')}` : undefined) : base ? `${base}/Containerfile` : undefined
  const short = name.split('/').pop()!
  const users = files
    .filter((f) => quadletType(f.name) === 'container')
    .filter((f) => getValues(f.content, 'Container', 'Image').some((img) => img === short || img === name || (!!tag && img === tag)))
    .map((f) => ({ name: f.name, unit: quadletUnit(f.name) }))
  return { tag, file, containerfile, context, users }
}

const QUADLET_SECTION_OF: Partial<Record<QuadletType, string>> = { container: 'Container', pod: 'Pod' }
const VOLUME_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/
const IMAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/

/** One Volume= line: a host path or a podman volume (with the .volume file that creates it). */
export interface QuadletMount {
  kind: 'bind' | 'volume'
  /** Host path (bind) or podman volume name. */
  source: string
  /** .volume Quadlet that creates the volume. */
  file?: string
  /** Path inside the container. */
  dest: string
  readOnly: boolean
}

/** The Volume= lines of a Quadlet; anonymous volumes are left out. */
export function quadletMounts(content: string, section: string, files: { name: string; content: string }[]): QuadletMount[] {
  const out: QuadletMount[] = []
  for (const v of getValues(content, section, 'Volume')) {
    const parts = v.split(':')
    if (parts.length < 2) continue // anonymous volume
    const src = parts[0]!
    const dest = parts[1]!
    const readOnly = (parts[2] ?? '').split(',').includes('ro')
    if (/^[/.~%]/.test(src)) out.push({ kind: 'bind', source: src, dest, readOnly })
    else if (src.endsWith('.volume')) {
      const file = files.find((f) => f.name.split('/').pop() === src)
      const name = (file && getValues(file.content, 'Volume', 'VolumeName')[0]) || `systemd-${src.replace(/\.volume$/, '')}`
      out.push({ kind: 'volume', source: name, file: file?.name, dest, readOnly })
    } else out.push({ kind: 'volume', source: src, dest, readOnly })
  }
  return out
}

function mounts(content: string, section: string, files: { name: string; content: string }[]) {
  const all = quadletMounts(content, section, files)
  return {
    named: all.filter((m) => m.kind === 'volume').map((m) => ({ name: m.source, file: m.file })),
    binds: all.filter((m) => m.kind === 'bind').map((m) => m.source),
  }
}

/** Value of Key= lines in [section], continuation lines not joined. */
export function quadletValues(content: string, section: string, key: string): string[] {
  return getValues(content, section, key)
}

/** files: every Quadlet file with its content, the one being deleted included. */
export function removalPlan(name: string, files: { name: string; content: string }[]): RemovalPlan {
  const self = files.find((f) => f.name === name)
  if (!self || quadletType(name) !== 'container') return { volumes: [], binds: [] }
  const others = files.filter((f) => f.name !== name && (quadletType(f.name) === 'container' || quadletType(f.name) === 'pod'))
  const otherImages = new Set(others.flatMap((f) => getValues(f.content, 'Container', 'Image')))
  const otherVolumes = new Set(others.flatMap((f) => mounts(f.content, QUADLET_SECTION_OF[quadletType(f.name)]!, files).named.map((v) => v.name)))
  const image = getValues(self.content, 'Container', 'Image')[0]
  const { named, binds } = mounts(self.content, 'Container', files)
  const seen = new Set<string>()
  return {
    image: image && IMAGE_NAME.test(image) && !/\.(image|build)$/.test(image) ? { name: image, shared: otherImages.has(image) } : undefined,
    volumes: named.filter((v) => VOLUME_NAME.test(v.name) && !seen.has(v.name) && seen.add(v.name)).map((v) => ({ ...v, shared: otherVolumes.has(v.name) })),
    binds: [...new Set(binds)],
  }
}

// ---------- start at boot ----------

/** [Install] keys that hook a unit into a target; Alias= and Also= do not start anything. */
const BOOT_KEYS = ['WantedBy', 'RequiredBy', 'UpheldBy']
export const QUADLET_BOOT_TARGET = 'multi-user.target'

/** Whether the file starts its unit at boot (Quadlet units are generated: systemctl enable does not apply). */
export function quadletBoots(content: string): boolean {
  // Like systemd: an empty assignment resets the list of that key.
  const lists = new Map<string, number>()
  for (const e of parseIni(content))
    if (e.kind === 'kv' && e.section === 'Install' && BOOT_KEYS.includes(e.key!)) lists.set(e.key!, e.value!.trim() ? (lists.get(e.key!) ?? 0) + e.value!.trim().split(/\s+/).length : 0)
  return [...lists.values()].some((n) => n > 0)
}

/**
 * Start at boot on: WantedBy=multi-user.target under [Install] (added if missing).
 * Off: the WantedBy=/RequiredBy=/UpheldBy= lines go, and an [Install] section left without keys goes too.
 * On replaces those lines as well, so an empty WantedBy= further down cannot reset it.
 */
export function withQuadletBoot(content: string, enabled: boolean): string {
  if (quadletBoots(content) === enabled) return content
  const lines = content.split('\n')
  const entries = parseIni(content)
  const drop = new Set<number>()
  const mark = (e: IniEntry) => {
    for (let i = e.start; i <= e.end; i++) drop.add(i)
  }
  for (const e of entries) if (e.kind === 'kv' && e.section === 'Install' && BOOT_KEYS.includes(e.key!)) mark(e)
  const install = entries.find((e) => e.kind === 'section' && e.section === 'Install')
  if (enabled) {
    const out = lines.flatMap((l, i) => (drop.has(i) ? [] : i === install?.end ? [l, `WantedBy=${QUADLET_BOOT_TARGET}`] : [l])).join('\n')
    return install ? out : `${out.replace(/\s+$/, '')}\n\n[Install]\nWantedBy=${QUADLET_BOOT_TARGET}\n`
  }
  // Sections named [Install] whose keys are all gone: header, comments and blank lines with them.
  for (let i = 0; i < entries.length; i++) {
    if (entries[i]!.kind !== 'section' || entries[i]!.section !== 'Install') continue
    let j = i + 1
    while (j < entries.length && entries[j]!.kind !== 'section') j++
    const body = entries.slice(i + 1, j)
    if (body.every((e) => e.kind !== 'kv' || drop.has(e.start))) for (const e of entries.slice(i, j)) mark(e)
  }
  const kept = lines.filter((_, i) => !drop.has(i)).join('\n')
  return `${kept.replace(/\s+$/, '')}\n`
}
