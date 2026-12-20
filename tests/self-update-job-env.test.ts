import { afterEach, expect, it, vi } from 'vitest'

const calls: string[][] = []
vi.mock('~/server/exec', () => ({
  run: async (argv: string[]) => {
    calls.push(argv)
    // no other job active; systemd-run succeeds
    return { code: 0, stdout: '', stderr: '' }
  },
}))

const { SystemdLauncher } = await import('~/server/packages/jobs')

afterEach(() => {
  vi.unstubAllEnvs()
  calls.length = 0
})

it('the job unit gets QUADECK_SELF_UPDATE, so "off" is also checked where root acts', async () => {
  vi.stubEnv('QUADECK_SELF_UPDATE', 'off')
  const lines: string[] = []
  const launcher = new SystemdLauncher()
  // follow() polls the journal in the background; stop it right away
  ;(launcher as unknown as { follow: () => Promise<void> }).follow = async () => {}
  await launcher.start('t1', { kind: 'self-update', version: '9.9.9' }, { line: (l) => lines.push(l), exit: () => {} })
  const systemdRun = calls.find((a) => a[0] === 'systemd-run')!
  expect(systemdRun).toContain('--setenv=QUADECK_SELF_UPDATE=off')
})
