import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { diffLines, hunks, MAX_EDITS } from '~/lib/diff'
import { generatedUnit, generatorDiagnostics, missingReferences, SystemPodmanAdmin } from '~/server/quadlets/backend'
import { composeToQuadlets } from '~/server/quadlets/compose'
import { getValue, getValues, lintQuadlet, parseIni, setValues } from '~/shared/ini'
import { assertQuadletName, buildInfo, quadletBoots, quadletUnit, removalPlan, withQuadletBoot } from '~/shared/quadlets'
import { getToml, setToml } from '~/shared/toml-edit'

const FILE = `# Jellyfin
[Unit]
Description=Jellyfin

[Container]
Image=docker.io/jellyfin/jellyfin:latest
# Medien nur lesend
Volume=/srv/a:/config:Z
Volume=/mnt/media:/media:ro
Exec=--foo \\
  --bar
Unknown=keep me

[Install]
WantedBy=multi-user.target
`

describe('ini', () => {
  it('parses sections, continuation lines and comments', () => {
    const e = parseIni(FILE)
    expect(getValues(FILE, 'Container', 'Volume')).toEqual(['/srv/a:/config:Z', '/mnt/media:/media:ro'])
    expect(getValue(FILE, 'Container', 'Exec')).toBe('--foo  --bar')
    expect(e.filter((x) => x.kind === 'comment')).toHaveLength(2)
  })

  it('changes one key and keeps everything else byte for byte', () => {
    const out = setValues(FILE, 'Container', 'Image', ['docker.io/jellyfin/jellyfin:10.9'])
    expect(out).toBe(FILE.replace('jellyfin:latest', 'jellyfin:10.9'))
  })

  it('replaces multi values in place, removes surplus ones and appends new keys to the section', () => {
    let out = setValues(FILE, 'Container', 'Volume', ['/x:/y'])
    expect(out).toContain('# Medien nur lesend\nVolume=/x:/y\nExec=--foo')
    expect(getValues(out, 'Container', 'Volume')).toEqual(['/x:/y'])
    out = setValues(out, 'Container', 'PublishPort', ['8096:8096'])
    expect(out).toContain('Unknown=keep me\nPublishPort=8096:8096\n\n[Install]')
    out = setValues(out, 'Container', 'Exec', [])
    expect(out).not.toContain('--bar')
    expect(out).toContain('Unknown=keep me')
  })

  it('creates missing sections ([Unit] at the top)', () => {
    const base = '[Container]\nImage=x\n'
    expect(setValues(base, 'Service', 'Restart', ['always'])).toBe('[Container]\nImage=x\n\n[Service]\nRestart=always\n')
    expect(setValues(base, 'Unit', 'Description', ['d']).startsWith('[Unit]\nDescription=d\n\n[Container]')).toBe(true)
  })

  it('lints quadlet files line by line', () => {
    expect(lintQuadlet(FILE, 'container')).toEqual([{ line: 12, severity: 'warning', message: 'Unbekannter Schlüssel Unknown in [Container]' }])
    const bad = 'Image=x\n[Container]\nContainerName=a\nContainerName=b\nAutoUpdate=sometimes\nnot a line\n[Network]\n'
    const d = lintQuadlet(bad, 'container')
    expect(d.map((x) => [x.line, x.severity])).toEqual([
      [1, 'error'],
      [4, 'warning'],
      [5, 'warning'],
      [6, 'error'],
      [7, 'error'],
      [undefined, 'error'],
    ])
    expect(d.at(-1)!.message).toBe('Image= fehlt')
    expect(lintQuadlet('[Network]\n', 'network')).toEqual([])
    expect(lintQuadlet('[Network]\n', 'container')[1]!.message).toBe('Abschnitt [Container] fehlt')
  })
})

describe('names', () => {
  it('validates names and derives units', () => {
    expect(() => assertQuadletName('jellyfin.container')).not.toThrow()
    expect(() => assertQuadletName('media/jellyfin.container')).not.toThrow()
    for (const bad of ['../x.container', 'a/b/c.container', '.hidden.container', 'x.service', 'x y.container', '/abs.container']) expect(() => assertQuadletName(bad)).toThrow()
    expect(quadletUnit('media/jellyfin.container')).toBe('jellyfin.service')
    expect(quadletUnit('immich.network')).toBe('immich-network.service')
    expect(quadletUnit('app.pod')).toBe('app-pod.service')
  })
})

describe('toml', () => {
  const conf = '# Kurznamen\nunqualified-search-registries = ["docker.io"]\n\n[aliases]\n"x" = "y"\n'
  it('reads and edits single keys, keeping comments', () => {
    expect(getToml(conf, '', 'unqualified-search-registries')).toEqual(['docker.io'])
    let out = setToml(conf, '', 'unqualified-search-registries', ['docker.io', 'quay.io'])
    expect(out).toBe(conf.replace('["docker.io"]', '["docker.io", "quay.io"]'))
    out = setToml(out, '', 'short-name-mode', 'enforcing')
    expect(out.split('\n').slice(0, 3)).toEqual(['# Kurznamen', 'unqualified-search-registries = ["docker.io", "quay.io"]', ''])
    expect(out).toContain('short-name-mode = "enforcing"\n[aliases]')
    out = setToml(out, 'engine', 'image_parallel_copies', 4)
    expect(out).toContain('[engine]\nimage_parallel_copies = 4')
    expect(Bun.TOML.parse(out)).toMatchObject({ 'short-name-mode': 'enforcing', engine: { image_parallel_copies: 4 } })
    expect(setToml(out, '', 'short-name-mode', undefined)).not.toContain('short-name-mode')
  })
})

describe('toml with multi-line values and array tables', () => {
  const conf = `unqualified-search-registries = [
  "registry.fedoraproject.org", # Fedora
  'docker.io',
]
short-name-mode = "enforcing"

[[registry]]
location = "docker.io"
insecure = false

[[registry.mirror]]
location = "mirror.local"

[engine] # runtime settings
events_logger = "file"
`

  it('reads arrays over several lines and ignores keys of [[tables]]', () => {
    expect(getToml(conf, '', 'unqualified-search-registries')).toEqual(['registry.fedoraproject.org', 'docker.io'])
    expect(getToml(conf, '', 'location')).toBeUndefined()
    expect(getToml(conf, 'registry', 'location')).toBeUndefined()
    expect(getToml(conf, 'engine', 'events_logger')).toBe('file')
  })

  it('replaces and removes the whole entry and keeps the file valid', () => {
    const set = setToml(conf, '', 'unqualified-search-registries', ['quay.io'])
    expect(set).toContain('unqualified-search-registries = ["quay.io"]\nshort-name-mode')
    expect(Bun.TOML.parse(set)).toMatchObject({ 'unqualified-search-registries': ['quay.io'], registry: [{ location: 'docker.io' }] })
    const removed = setToml(conf, '', 'unqualified-search-registries', undefined)
    expect(removed.startsWith('short-name-mode')).toBe(true)
    expect(() => Bun.TOML.parse(removed)).not.toThrow()
    const engine = setToml(conf, 'engine', 'image_parallel_copies', 4)
    expect(Bun.TOML.parse(engine)).toMatchObject({ engine: { events_logger: 'file', image_parallel_copies: 4 } })
    const top = setToml('[[registry]]\nlocation = "a"\n', '', 'short-name-mode', 'permissive')
    expect(top.startsWith('short-name-mode = "permissive"\n[[registry]]')).toBe(true)
  })
})

describe('diff', () => {
  it('produces a minimal line diff with context hunks', () => {
    const a = 'a\nb\nc\nd\ne\nf\ng\nh\ni'
    const b = 'a\nb\nc\nd\nE\nf\ng\nh\ni\nj'
    const d = diffLines(a, b)
    expect(d.filter((l) => l.op !== ' ')).toEqual([
      { op: '-', text: 'e' },
      { op: '+', text: 'E' },
      { op: '+', text: 'j' },
    ])
    const h = hunks(d, 1)
    expect(h.map((l) => (l ? l.op + l.text : null))).toEqual([' d', '-e', '+E', ' f', null, ' i', '+j'])
  })

  it('stays fast and small on large files (the old table needed n·m memory)', () => {
    const big = Array.from({ length: 40_000 }, (_, i) => `line ${i}`).join('\n')
    const t = performance.now()
    const d = diffLines(big, big.replace('line 20000', 'LINE').replace('line 30000\n', ''))
    expect(d.filter((l) => l.op !== ' ')).toEqual([
      { op: '-', text: 'line 20000' },
      { op: '+', text: 'LINE' },
      { op: '-', text: 'line 30000' },
    ])
    expect(performance.now() - t).toBeLessThan(2000)
  })

  it('shows a completely rewritten file as removed and re-added beyond the edit limit', () => {
    const a = Array.from({ length: MAX_EDITS + 10 }, (_, i) => `a${i}`).join('\n')
    const b = Array.from({ length: MAX_EDITS + 10 }, (_, i) => `b${i}`).join('\n')
    const d = diffLines(a, b)
    expect(
      d
        .filter((l) => l.op === '-')
        .map((l) => l.text)
        .join('\n'),
    ).toBe(a)
    expect(
      d
        .filter((l) => l.op === '+')
        .map((l) => l.text)
        .join('\n'),
    ).toBe(b)
  })

  it('always reproduces both texts', () => {
    for (let r = 0; r < 500; r++) {
      const rnd = () => Array.from({ length: Math.floor(Math.random() * 15) }, () => 'abc'[Math.floor(Math.random() * 3)]).join('\n')
      const a = rnd()
      const b = rnd()
      const d = diffLines(a, b)
      expect(
        d
          .filter((l) => l.op !== '+')
          .map((l) => l.text)
          .join('\n'),
      ).toBe(a)
      expect(
        d
          .filter((l) => l.op !== '-')
          .map((l) => l.text)
          .join('\n'),
      ).toBe(b)
    }
  })
})

describe('saving a Quadlet over a newer version', () => {
  it('refuses when the file changed since it was loaded, or a "new" file already exists', async () => {
    const { contentHash } = await import('~/shared/caddy')
    const root = mkdtempSync(join(tmpdir(), 'qd-quadlet-expected-'))
    const dir = join(root, 'systemd')
    mkdirSync(dir)
    writeFileSync(join(dir, 'web.container'), '[Container]\nImage=docker.io/library/nginx\n')
    const admin = new SystemPodmanAdmin({ dir, gitDir: join(root, 'git'), confDir: root, manager: async () => '' })
    const loaded = readFileSync(join(dir, 'web.container'), 'utf8')
    writeFileSync(join(dir, 'web.container'), '[Container]\nImage=docker.io/library/nginx:1.27\n') // saved elsewhere
    await expect(admin.writeQuadlet('web.container', '[Container]\nImage=docker.io/library/caddy\n', false, contentHash(loaded))).rejects.toMatchObject({ status: 409 })
    expect(readFileSync(join(dir, 'web.container'), 'utf8')).toContain('nginx:1.27')
    await expect(admin.writeQuadlet('web.container', '[Container]\nImage=docker.io/library/caddy\n', false, contentHash(''))).rejects.toMatchObject({ status: 409 })
    await admin.writeQuadlet('web.container', '[Container]\nImage=docker.io/library/caddy\n', false, contentHash(readFileSync(join(dir, 'web.container'), 'utf8')))
    expect(readFileSync(join(dir, 'web.container'), 'utf8')).toContain('caddy')
  })
})

describe('compose import', () => {
  const doc = Bun.YAML.parse(`
services:
  web:
    image: nginx
    container_name: My Web
    ports: ["8080:80", { target: 443, published: 8443 }]
    volumes: ["data:/usr/share/nginx/html", "./conf:/etc/nginx/conf.d:ro"]
    environment: { TZ: Europe/Berlin, EMPTY: null }
    depends_on: [db]
    restart: unless-stopped
    healthcheck: { test: ["CMD-SHELL", "curl -f http://localhost"], interval: 30s }
    command: ["nginx", "-g", "daemon off;"]
    deploy: { replicas: 2 }
  db:
    image: ghcr.io/x/postgres:16
    environment: ["POSTGRES_PASSWORD=secret\\nInjected=1"]
volumes:
  data: {}
`)
  it('turns services into .container files plus network and volumes', () => {
    const r = composeToQuadlets(doc, 'Shop')
    expect(r.files.map((f) => f.name)).toEqual(['Shop.network', 'data.volume', 'web.container', 'db.container'])
    const web = r.files.find((f) => f.name === 'web.container')!.content
    expect(getValue(web, 'Container', 'Image')).toBe('docker.io/library/nginx')
    expect(getValue(web, 'Container', 'ContainerName')).toBe('My-Web')
    expect(getValues(web, 'Container', 'PublishPort')).toEqual(['8080:80', '8443:443'])
    expect(getValues(web, 'Container', 'Volume')).toEqual(['data.volume:/usr/share/nginx/html', './conf:/etc/nginx/conf.d:ro'])
    expect(getValues(web, 'Container', 'Environment')).toEqual(['TZ=Europe/Berlin', 'EMPTY'])
    expect(getValue(web, 'Container', 'Network')).toBe('Shop.network')
    expect(getValue(web, 'Container', 'HealthCmd')).toBe('curl -f http://localhost')
    expect(getValue(web, 'Container', 'Exec')).toBe('nginx -g "daemon off;"')
    expect(getValues(web, 'Unit', 'Requires')).toEqual(['db.service'])
    expect(getValue(web, 'Service', 'Restart')).toBe('always')
    expect(lintQuadlet(web, 'container').filter((d) => d.severity === 'error')).toEqual([])
    const db = r.files.find((f) => f.name === 'db.container')!.content
    expect(getValue(db, 'Container', 'Image')).toBe('ghcr.io/x/postgres:16')
    // A newline in a value must not create a new key.
    expect(getValue(db, 'Container', 'Injected')).toBe('')
    expect(r.warnings).toEqual(expect.arrayContaining(['web: relativer Pfad ./conf – in einen absoluten Pfad ändern', 'web: deploy: wird nicht übernommen']))
  })

  it('reports non-compose input', () => {
    expect(composeToQuadlets({ foo: 1 }, 'x').warnings[0]).toContain('Keine services')
  })
})

describe('generator output', () => {
  it('maps generator errors to lines and extracts the generated unit', () => {
    const content = '[Container]\nImage=x\nFoo=bar\n'
    // Captured from podman 4.9 quadlet -dryrun.
    const stderr = [
      'quadlet-generator[42]: Loading source unit file /tmp/q/web.container',
      `quadlet-generator[42]: converting "web.container": unsupported key 'Foo' in group 'Container' in /tmp/q/web.container`,
      'quadlet-generator[42]: Warning: web.container specifies the image "x" which not a fully qualified image name.',
      'quadlet-generator[42]: converting "other.container": broken',
    ].join('\n')
    expect(generatorDiagnostics(stderr, 'web.container', content)).toEqual([
      { severity: 'error', line: 3, message: `Generator: converting "web.container": unsupported key 'Foo' in group 'Container'` },
      { severity: 'warning', line: undefined, message: 'Generator: web.container specifies the image "x" which not a fully qualified image name.' },
    ])
    expect(missingReferences('[Container]\nNetwork=app.network\nVolume=data.volume:/d\nVolume=/srv:/srv\nNetwork=host\n', 'web.container', ['app.network'])).toEqual([
      { line: 3, severity: 'warning', message: 'data.volume gibt es (noch) nicht – die Unit startet sonst nicht' },
    ])
    expect(generatedUnit('---a.service---\n[Unit]\nA\n---web.service---\n[Unit]\nB\n', 'web.service')).toBe('[Unit]\nB')
  })
})

describe('SystemPodmanAdmin on a temp directory', () => {
  it('writes with git history, validates first, restores revisions and deletes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qd-quadlets-'))
    const dir = join(root, 'systemd')
    const calls: string[] = []
    const admin = new SystemPodmanAdmin({
      dir,
      gitDir: join(root, 'git'),
      confDir: root,
      manager: async (m: string, _s?: string, ...a: string[]) => {
        calls.push([m, ...a].join(' '))
        return ''
      },
    })
    await expect(admin.writeQuadlet('web.container', '[Container]\n', false)).rejects.toMatchObject({ status: 422 })
    expect(existsSync(join(dir, 'web.container'))).toBe(false)

    const r = await admin.writeQuadlet('web.container', '[Container]\nImage=docker.io/library/nginx\n', true)
    expect(r).toMatchObject({ unit: 'web.service', restarted: true })
    expect(calls).toEqual(['Reload', 'RestartUnit web.service replace'])
    await admin.writeQuadlet('web.container', '[Container]\nImage=docker.io/library/nginx:1.27\n', false)
    expect(await admin.quadlets()).toMatchObject([{ name: 'web.container', type: 'container', unit: 'web.service' }])

    const hist = await admin.quadletHistory('web.container')
    expect(hist.map((h) => h.message)).toEqual(['web.container geändert', 'web.container angelegt'])
    expect(await admin.quadletRevision('web.container', hist[1]!.id)).toBe('[Container]\nImage=docker.io/library/nginx\n')
    await expect(admin.quadletRevision('web.container', 'HEAD~1')).rejects.toMatchObject({ status: 400 })

    await admin.deleteQuadlet('web.container')
    expect(existsSync(join(dir, 'web.container'))).toBe(false)
    expect((await admin.quadletHistory('web.container'))[0]!.message).toBe('web.container gelöscht')
    // The Quadlet directory itself stays free of .git.
    expect(existsSync(join(dir, '.git'))).toBe(false)
  })

  it('deletes with image and volumes, keeps host folders and what others still use', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qd-remove-'))
    const dir = join(root, 'systemd')
    mkdirSync(dir)
    writeFileSync(join(dir, 'app.container'), '[Container]\nImage=docker.io/library/app:1\nVolume=app-data.volume:/data\nVolume=cache:/cache\nVolume=shared:/s\nVolume=/srv/app:/config:Z\n')
    writeFileSync(join(dir, 'app-data.volume'), '[Volume]\n')
    writeFileSync(join(dir, 'other.container'), '[Container]\nImage=docker.io/library/other\nVolume=shared:/s\n')
    const calls: string[] = []
    const exec = async (argv: string[]) => {
      calls.push(argv.join(' '))
      return { code: argv[1] === 'rmi' ? 2 : 0, stdout: '', stderr: argv[1] === 'rmi' ? 'image is in use by a container' : '' }
    }
    const admin = new SystemPodmanAdmin({
      dir,
      gitDir: join(root, 'git'),
      confDir: root,
      manager: async (m: string, _s?: string, ...a: string[]) => {
        calls.push([m, ...a].join(' '))
        return ''
      },
      exec,
    })
    const r = await admin.deleteQuadlet('app.container', { image: true, volumes: true })
    expect(calls).toEqual([
      'systemctl stop app.service',
      'StopUnit app-data-volume.service replace',
      'Reload',
      'podman volume rm -- systemd-app-data',
      'podman volume rm -- cache',
      'podman rmi -- docker.io/library/app:1',
    ])
    expect(r.warnings).toEqual([expect.stringContaining('docker.io/library/app:1')])
    expect(existsSync(join(dir, 'app.container'))).toBe(false)
    expect(existsSync(join(dir, 'app-data.volume'))).toBe(false)
    expect(existsSync(join(dir, 'other.container'))).toBe(true)

    // Without the boxes only the unit and the file go.
    calls.length = 0
    const r2 = await admin.deleteQuadlet('other.container')
    expect(calls).toEqual(['StopUnit other.service replace', 'Reload'])
    expect(r2.warnings).toEqual([])
  })

  it('deletes nothing when the unit does not stop, but lets a never-loaded unit go', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qd-remove-stuck-'))
    const dir = join(root, 'systemd')
    mkdirSync(dir)
    writeFileSync(join(dir, 'app.container'), '[Container]\nImage=docker.io/library/app:1\nVolume=app-data.volume:/data\n')
    writeFileSync(join(dir, 'app-data.volume'), '[Volume]\n')
    let state = 'deactivating'
    const calls: string[] = []
    const exec = async (argv: string[]) => {
      calls.push(argv.join(' '))
      if (argv[1] === 'stop') return { code: 1, stdout: '', stderr: 'Job for app.service canceled.' }
      if (argv[1] === 'is-active') return { code: 3, stdout: `${state}\n`, stderr: '' }
      return { code: 0, stdout: '', stderr: '' }
    }
    const admin = new SystemPodmanAdmin({ dir, gitDir: join(root, 'git'), confDir: root, manager: async () => '', exec })
    await expect(admin.deleteQuadlet('app.container', { image: true, volumes: true })).rejects.toMatchObject({ status: 409 })
    expect(existsSync(join(dir, 'app.container'))).toBe(true)
    expect(existsSync(join(dir, 'app-data.volume'))).toBe(true)
    expect(calls.some((c) => c.startsWith('podman'))).toBe(false)

    state = 'inactive' // e.g. "Unit app.service not loaded."
    await admin.deleteQuadlet('app.container', { image: true, volumes: true })
    expect(existsSync(join(dir, 'app.container'))).toBe(false)
  })

  it('validates TOML before writing podman configs and keeps a backup', async () => {
    const root = mkdtempSync(join(tmpdir(), 'qd-conf-'))
    writeFileSync(join(root, 'registries.conf'), 'unqualified-search-registries = ["docker.io"]\n')
    const admin = new SystemPodmanAdmin({ dir: join(root, 'systemd'), gitDir: join(root, 'git'), confDir: root, manager: async () => '' })
    await expect(admin.writePodmanConfig('registries.conf', 'broken = [')).rejects.toMatchObject({ status: 422 })
    await expect(admin.writePodmanConfig('storage.conf', 'a = 1')).rejects.toMatchObject({ status: 400 })
    await admin.writePodmanConfig('registries.conf', 'unqualified-search-registries = ["quay.io"]\n')
    expect(readFileSync(join(root, 'registries.conf'), 'utf8')).toContain('quay.io')
    expect(readFileSync(join(root, 'registries.conf.quadeck-bak'), 'utf8')).toContain('docker.io')
    await expect(admin.setAutoUpdateTimer(true, 'daily; rm -rf /')).rejects.toMatchObject({ status: 400 })
  })
})

describe('removalPlan', () => {
  const files = [
    {
      name: 'app.container',
      content: '[Container]\nImage=docker.io/library/app:1\nVolume=db.volume:/var/lib/db\nVolume=cache:/cache:Z\nVolume=/srv/app:/config\nVolume=./rel:/x\nVolume=/anonymous\nVolume=-rf:/bad\n',
    },
    { name: 'db.volume', content: '[Volume]\nVolumeName=appdb\n' },
    { name: 'web.container', content: '[Container]\nImage=docker.io/library/app:1\nVolume=cache:/c\n' },
    { name: 'built.container', content: '[Container]\nImage=app.build\n' },
  ]
  it('lists the image, named volumes and host folders', () => {
    expect(removalPlan('app.container', files)).toEqual({
      image: { name: 'docker.io/library/app:1', shared: true },
      volumes: [
        { name: 'appdb', file: 'db.volume', shared: false },
        { name: 'cache', shared: true },
      ],
      binds: ['/srv/app', './rel'],
    })
  })
  it('offers nothing for images built by Quadlet or other file types', () => {
    expect(removalPlan('built.container', files)).toEqual({ image: undefined, volumes: [], binds: [] })
    expect(removalPlan('db.volume', files)).toEqual({ volumes: [], binds: [] })
  })
})

describe('ini line endings and blank lines', () => {
  it('keeps CRLF files CRLF', () => {
    expect(setValues('[A]\r\nK=1\r\n', 'A', 'X', ['2'])).toBe('[A]\r\nK=1\r\nX=2\r\n')
    expect(setValues('[Service]\r\nA=1\r\n', 'Install', 'WantedBy', ['default.target'])).toBe('[Service]\r\nA=1\r\n\r\n[Install]\r\nWantedBy=default.target\r\n')
    expect(setValues('[Service]\r\nA=1\r\n', 'Unit', 'Description', ['x'])).toBe('[Unit]\r\nDescription=x\r\n\r\n[Service]\r\nA=1\r\n')
  })
  it("leaves the user's blank lines alone when [Unit] is added on top", () => {
    expect(setValues('[Service]\nA=1\n\n\n\nB=2\n', 'Unit', 'Description', ['x'])).toBe('[Unit]\nDescription=x\n\n[Service]\nA=1\n\n\n\nB=2\n')
    expect(setValues('', 'Unit', 'Description', ['x'])).toBe('[Unit]\nDescription=x\n')
  })
})

describe('start at boot', () => {
  const base = '[Unit]\nDescription=x\n\n[Container]\nImage=docker.io/library/nginx\n'

  it('adds [Install] when there is none, and takes it out again', () => {
    const on = withQuadletBoot(base, true)
    expect(on).toBe(`${base}\n[Install]\nWantedBy=multi-user.target\n`)
    expect(quadletBoots(on)).toBe(true)
    expect(withQuadletBoot(on, true)).toBe(on)
    expect(withQuadletBoot(on, false)).toBe(base)
    expect(quadletBoots(base)).toBe(false)
  })

  it('keeps an [Install] section with other keys, comments and the sections after it', () => {
    const f = '[Container]\nImage=x\n\n[Install]\n# boot\nWantedBy=default.target\nRequiredBy=media.target\nAlias=web.service\n\n[Service]\nRestart=always\n'
    const off = withQuadletBoot(f, false)
    expect(off).toBe('[Container]\nImage=x\n\n[Install]\n# boot\nAlias=web.service\n\n[Service]\nRestart=always\n')
    expect(quadletBoots(off)).toBe(false)
    // Back on: into the section that is there, not a second one.
    expect(withQuadletBoot(off, true)).toBe('[Container]\nImage=x\n\n[Install]\nWantedBy=multi-user.target\n# boot\nAlias=web.service\n\n[Service]\nRestart=always\n')
  })

  it('UpheldBy= counts too; an empty WantedBy= does not; a file without final newline', () => {
    expect(quadletBoots('[Container]\nImage=x\n[Install]\nUpheldBy=multi-user.target\n')).toBe(true)
    expect(withQuadletBoot('[Container]\nImage=x\n[Install]\nUpheldBy=multi-user.target\n', false)).toBe('[Container]\nImage=x\n')
    expect(quadletBoots('[Container]\nImage=x\n[Install]\nWantedBy=\n')).toBe(false)
    // An empty assignment resets the list, as in systemd: switching on must not leave it behind.
    const reset = '[Container]\nImage=x\n\n[Install]\nWantedBy=default.target\nWantedBy=\n'
    expect(quadletBoots(reset)).toBe(false)
    expect(withQuadletBoot(reset, true)).toBe('[Container]\nImage=x\n\n[Install]\nWantedBy=multi-user.target\n')
    expect(quadletBoots('[Container]\nWantedBy=multi-user.target\n')).toBe(false) // not in [Install]
    expect(withQuadletBoot('[Container]\nImage=x', true)).toBe('[Container]\nImage=x\n\n[Install]\nWantedBy=multi-user.target\n')
  })

  it('drops an emptied [Install] in the middle of the file', () => {
    const f = '[Container]\nImage=x\n\n[Install]\nWantedBy=multi-user.target\n\n[Service]\nRestart=always\n'
    expect(withQuadletBoot(f, false)).toBe('[Container]\nImage=x\n\n[Service]\nRestart=always\n')
  })

  it('saves through the normal write: history and reload, nothing restarted', async () => {
    const root = mkdtempSync(join(tmpdir(), 'quadeck-boot-'))
    const dir = join(root, 'systemd')
    mkdirSync(dir)
    writeFileSync(join(dir, 'web.container'), base)
    const calls: string[] = []
    const admin = new SystemPodmanAdmin({
      dir,
      gitDir: join(root, 'git'),
      manager: async (method) => {
        calls.push(method)
        return ''
      },
    })
    const r = await admin.setQuadletBoot('web.container', true)
    expect(r).toEqual({ unit: 'web.service', restarted: false })
    expect(readFileSync(join(dir, 'web.container'), 'utf8')).toContain('[Install]\nWantedBy=multi-user.target')
    expect(calls).toEqual(['Reload'])
    // Already off: no write, no reload.
    calls.length = 0
    await admin.setQuadletBoot('web.container', false)
    await admin.setQuadletBoot('web.container', false)
    expect(calls).toEqual(['Reload'])
    expect(quadletBoots(readFileSync(join(dir, 'web.container'), 'utf8'))).toBe(false)
  })
})

describe('build files', () => {
  const D = '/etc/containers/systemd'
  const files = [
    { name: 'tools.build', content: '[Build]\nImageTag=localhost/tools:latest\nSetWorkingDirectory=/srv/tools\nFile=Containerfile\n' },
    { name: 'tools.container', content: '[Container]\nImage=tools.build\n' },
    { name: 'tools-cli.container', content: '[Container]\nImage=localhost/tools:latest\n' },
    { name: 'web.container', content: '[Container]\nImage=docker.io/library/nginx\n' },
    { name: 'sub/app.build', content: '[Build]\nFile=./Dockerfile\nSetWorkingDirectory=file\n' },
    { name: 'remote.build', content: '[Build]\nFile=https://example.org/Containerfile\nSetWorkingDirectory=unit\n' },
  ]

  it('finds the image, the Containerfile and the containers that run it (by file name or by tag)', () => {
    expect(buildInfo('tools.build', files, D)).toEqual({
      tag: 'localhost/tools:latest',
      file: 'Containerfile',
      containerfile: '/srv/tools/Containerfile',
      context: '/srv/tools',
      users: [
        { name: 'tools.container', unit: 'tools.service' },
        { name: 'tools-cli.container', unit: 'tools-cli.service' },
      ],
    })
  })

  it("resolves a relative File= next to the .build file; a URL or the unit's directory stay as written", () => {
    expect(buildInfo('sub/app.build', files, D)).toMatchObject({ containerfile: '/etc/containers/systemd/sub/Dockerfile', users: [] })
    const remote = buildInfo('remote.build', files, D)
    expect(remote.containerfile).toBeUndefined()
    expect(remote.file).toBe('https://example.org/Containerfile')
    expect(buildInfo('web.container', files, D)).toEqual({ users: [] })
  })
})
