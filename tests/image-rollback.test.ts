import { describe, expect, it } from 'vitest'
import { type ImageUpdateIo, updateImage } from '~/server/packages/images'

const item = { unit: 'jellyfin.service', image: 'docker.io/jellyfin/jellyfin:latest', policy: 'registry' }

/** A host where images listed in `broken` do not stay up; `how` they break: right at the start or a moment later. */
function host(broken: string[], how: 'start' | 'later' = 'start') {
  const s = { name: 'old', running: 'old', restarts: 0, commands: [] as string[], log: [] as string[] }
  const io: ImageUpdateIo = {
    async exec(argv) {
      s.commands.push(argv.slice(0, 2).join(' '))
      if (argv[1] === 'pull') s.name = 'new'
      if (argv[1] === 'tag') s.name = argv[2]!
      if (argv[1] === 'restart') {
        s.running = s.name
        if (broken.includes(s.running) && how === 'start') return 1
      }
      return 0
    },
    async capture(argv) {
      if (argv[1] === 'ps') return { code: 0, stdout: `${s.running}\n` }
      if (argv[1] === 'image') return { code: 0, stdout: `${s.name}\n` }
      return { code: 0, stdout: `ActiveState=active\nNRestarts=${s.restarts}\n` }
    },
    log: (l) => s.log.push(l),
    sleep: async () => {
      if (broken.includes(s.running)) s.restarts++
    },
  }
  return { s, io }
}

describe('updateImage', () => {
  it('pulls and restarts', async () => {
    const { s, io } = host([])
    expect(await updateImage(item, io)).toBe(0)
    expect(s.commands).toEqual(['podman pull', 'systemctl restart'])
    expect(s.running).toBe('new')
  })

  it('does not pull an image built on this machine', async () => {
    const { s, io } = host([])
    await updateImage({ ...item, policy: 'local' }, io)
    expect(s.commands).toEqual(['systemctl restart'])
  })

  for (const how of ['start', 'later'] as const)
    it(`goes back to the previous image when the new one fails (${how})`, async () => {
      const { s, io } = host(['new'], how)
      await expect(updateImage(item, io)).rejects.toThrow(/bisherige Image läuft wieder/)
      expect(s.running).toBe('old')
      expect(s.log).toHaveLength(1)
    })

  for (const [ended, ok] of [
    ['success', true],
    ['exit-code', false],
  ] as const)
    it(`a job that has already ended (${ended}) ${ok ? 'is fine' : 'failed'}`, async () => {
      const { s, io } = host([])
      const show = async (argv: string[]) => (argv[1] === 'show' ? { code: 0, stdout: `Type=notify\nActiveState=${ok ? 'inactive' : 'failed'}\nResult=${ended}\nNRestarts=0\n` } : io.capture(argv))
      const done = updateImage(item, { ...io, capture: show })
      if (ok) expect(await done).toBe(0)
      else await expect(done).rejects.toThrow()
      expect(s.commands.includes('podman tag')).toBe(!ok)
    })

  it('says so when the previous image does not run either', async () => {
    const { io } = host(['new', 'old'])
    await expect(updateImage(item, io)).rejects.toThrow(/Weder/)
  })
})
