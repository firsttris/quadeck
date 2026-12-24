import { join } from 'node:path'
import { verifyPassword } from '../auth'
import { quadletContents, SystemBackup } from '../backup/backend'
import { FixtureBackup } from '../backup/demo'
import { FixtureBoot, SystemBoot } from '../boot/backend'
import { CaddyManager, FixtureCaddyHost, SystemCaddyHost } from '../caddy/backend'
import { config } from '../config'
import { FixtureFiles, SystemFiles } from '../files/backend'
import { FixtureSpaceHost, SpaceScanner, SystemSpaceHost, spaceDir } from '../files/space'
import { FixtureFstabHost, FstabManager, SystemFstabHost } from '../fstab/backend'
import { FixtureHardware, SystemHardware } from '../hardware/collect'
import { bilingual } from '../lang'
import { FixtureNetwork, SystemNetwork } from '../network/collect'
import { selfArgv } from '../packages/jobs'
import { FixtureMaintenance, SystemMaintenance } from '../packages/maintenance'
import { FixturePodmanAdmin, SystemPodmanAdmin } from '../quadlets/backend'
import { FixtureShares, SystemShares } from '../shares/backend'
import { FixtureSmart, SystemSmart } from '../smart/backend'
import { FixturePower, SystemPower } from '../smart/power'
import { FixtureSsh, SystemSsh } from '../ssh/backend'
import { FixtureUnitEditor, SystemUnitEditor } from '../systemd/editor'
import { FixtureTimers, SystemTimers } from '../timers/backend'
import { FixtureUsers, SystemUsers } from '../users/backend'
import type { Privileged } from './actions'
import { logged } from './changes'
import { Gate, type UnlockMode } from './gate'
import { HelperClient } from './helper-client'
import { LocalPrivileged } from './local'

export function unlockMode(helperProcess: boolean): UnlockMode {
  const m = (process.env.QUADECK_UNLOCK ?? '').trim().toLowerCase()
  if (m === 'none' || m === 'system') return m
  // The Quadeck password lives in the web app's database: only usable when
  // everything runs in one process.
  if (m === 'quadeck') return helperProcess ? 'system' : 'quadeck'
  return 'system'
}

export function createGate(helperProcess: boolean) {
  return new Gate(unlockMode(helperProcess), Number(process.env.QUADECK_UNLOCK_MINUTES ?? 15) || 15, { verifyQuadeck: (pw) => verifyPassword(pw) })
}

let instance: Privileged | undefined

/**
 * Root → do it here. Otherwise → ask the helper (QUADECK_HELPER_SOCKET,
 * default /run/quadeck/helper.sock).
 */
export function privileged(): Privileged {
  if (instance) return instance
  const isRoot = process.getuid?.() === 0
  const fixtures = config().fixturesDir
  const files = fixtures ? new FixtureFiles(fixtures) : new SystemFiles()
  const maint = fixtures ? new FixtureMaintenance(fixtures, files as FixtureFiles) : new SystemMaintenance()
  const podman = fixtures ? new FixturePodmanAdmin(fixtures) : new SystemPodmanAdmin()
  instance =
    isRoot || fixtures
      ? // In one process, privileged work runs as if it were the helper (see bilingual()).
        bilingual(
          logged(
            new LocalPrivileged(
              createGate(false),
              config().podmanSocket,
              maint,
              podman,
              fixtures ? new FixtureShares(fixtures) : new SystemShares(),
              fixtures ? new FixtureSsh(fixtures) : new SystemSsh(),
              fixtures ? new FixtureSmart(fixtures) : new SystemSmart(),
              files,
              fixtures ? new FixtureTimers(fixtures) : new SystemTimers(),
              fixtures ? new FixtureUnitEditor(fixtures) : new SystemUnitEditor(),
              fixtures ? new FixtureNetwork(fixtures) : new SystemNetwork(),
              new FstabManager(fixtures ? new FixtureFstabHost(fixtures) : new SystemFstabHost()),
              fixtures ? new FixtureBoot(fixtures, async () => new Map((await maint.installed()).map((p) => [p.name, p.version]))) : new SystemBoot(),
              fixtures ? new FixtureUsers(fixtures) : new SystemUsers(),
              fixtures ? new FixtureHardware(fixtures) : new SystemHardware(),
              new CaddyManager(fixtures ? new FixtureCaddyHost(fixtures) : new SystemCaddyHost()),
              fixtures ? new FixtureBackup(quadletContents(podman)) : new SystemBackup({ self: selfArgv(), quadlets: quadletContents(podman) }),
              fixtures ? new FixturePower() : new SystemPower(),
              fixtures ? new SpaceScanner(new FixtureSpaceHost(fixtures), join(config().dataDir, 'space')) : new SpaceScanner(new SystemSpaceHost(), spaceDir()),
            ),
          ),
        )
      : new HelperClient(config().helperSocket)
  return instance
}
