// Container image updates via `podman auto-update` (containers with the
// io.containers.autoupdate label / AutoUpdate= in the Quadlet).

import { m } from '~/paraglide/messages'
import { msg } from '~/shared/i18n'
import type { ImageUpdate } from '~/shared/packages'
import { run } from '../exec'
import { parseAutoUpdate } from './parse'

export async function imageUpdates(): Promise<ImageUpdate[]> {
  if (!Bun.which('podman')) throw new Error(msg(m.packages_error_podmanMissing))
  const r = await run(['podman', 'auto-update', '--dry-run', '--format', 'json'], { timeoutMs: 180_000 })
  if (r.code !== 0) throw new Error(`podman auto-update: ${(r.stderr || r.stdout).trim()}`)
  return parseAutoUpdate(r.stdout)
}

/** What updateImage needs from the system; a test hands in its own. */
export interface ImageUpdateIo {
  /** Runs a command with its output in the job log. */
  exec(argv: string[]): Promise<number>
  capture(argv: string[]): Promise<{ stdout: string; code: number }>
  log(line: string): void
  sleep(ms: number): Promise<unknown>
}

/** A container that crashes right after its start is caught by watching its unit this long. */
export const SETTLE_MS = 10_000

/**
 * Updates the image of one unit like `podman auto-update --rollback` does for all: pull, restart,
 * and when the unit does not stay up, the previous image gets its name back and is started again.
 */
export async function updateImage(item: Pick<ImageUpdate, 'unit' | 'image' | 'policy'>, io: ImageUpdateIo): Promise<number> {
  const idOf = async () => {
    const r = await io.capture(['podman', 'image', 'inspect', '--format', '{{.Id}}', '--', item.image])
    return r.code === 0 ? r.stdout.trim() || undefined : undefined
  }
  // The image the container runs, not the one the name points to: a pull by hand may have moved the name already.
  const before = (await runningImage(item.unit, io)) ?? (await idOf())
  // policy "local": the new image was built here, there is nothing to pull
  if (item.policy !== 'local') {
    const pulled = await io.exec(['podman', 'pull', '--', item.image])
    if (pulled !== 0) return pulled
  }
  const after = await idOf()
  if ((await io.exec(['systemctl', 'restart', '--', item.unit])) === 0 && (await staysUp(item.unit, io))) return 0
  if (!before || before === after) throw new Error(msg(m.packages_error_imageRollbackFailed, { unit: item.unit }))
  io.log(msg(m.packages_note_imageRollback, { unit: item.unit }))
  const tagged = await io.exec(['podman', 'tag', before, item.image])
  if (tagged === 0) {
    await io.exec(['systemctl', 'reset-failed', '--', item.unit])
    if ((await io.exec(['systemctl', 'restart', '--', item.unit])) === 0 && (await staysUp(item.unit, io))) throw new Error(msg(m.packages_error_imageRolledBack, { unit: item.unit }))
  }
  throw new Error(msg(m.packages_error_imageRollbackFailed, { unit: item.unit }))
}

/** Image id of the container that belongs to the unit (label PODMAN_SYSTEMD_UNIT). */
async function runningImage(unit: string, io: ImageUpdateIo): Promise<string | undefined> {
  const r = await io.capture(['podman', 'ps', '--no-trunc', '--filter', `label=PODMAN_SYSTEMD_UNIT=${unit}`, '--format', '{{.ImageID}}'])
  return r.code === 0 ? r.stdout.trim().split('\n')[0] || undefined : undefined
}

/**
 * Active now, and still the same start after SETTLE_MS (a crash loop with Restart= counts restarts).
 * One that has ended by itself without an error (a job on a timer) is fine too.
 * A oneshot job is done when the restart returns; its exit code was the answer.
 */
async function staysUp(unit: string, io: ImageUpdateIo): Promise<boolean> {
  const state = async () => (await io.capture(['systemctl', 'show', '-p', 'Type,ActiveState,Result,NRestarts', '--', unit])).stdout
  const first = await state()
  if (/^Type=oneshot$/m.test(first)) return true
  const done = (s: string) => /^ActiveState=inactive$/m.test(s) && /^Result=success$/m.test(s)
  if (done(first)) return true
  if (!/^ActiveState=active$/m.test(first)) return false
  await io.sleep(SETTLE_MS)
  const then = await state()
  return then === first || done(then)
}
