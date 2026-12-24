import { globSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { APPS, appAt, appBadge } from '~/lib/apps'
import { resolveWallpaper, WALLPAPERS } from '~/lib/wallpaper'

describe('apps of the dock', () => {
  it('finds the app and the section of a page, also below a section', () => {
    expect(appAt('/')).toBeUndefined()
    expect(appAt('/shares')).toMatchObject({ app: { id: 'files' }, section: { to: '/shares' } })
    expect(appAt('/units/jellyfin')).toMatchObject({ app: { id: 'units' }, section: { to: '/units' } })
    expect(appAt('/notifications')).toMatchObject({ app: { id: 'settings' }, section: { to: '/notifications' } })
    expect(appAt('/unitsx')).toBeUndefined()
  })

  it('every page except the start page belongs to an app', () => {
    const pages = globSync('src/routes/_app/*.tsx')
      .map(
        (f) =>
          `/${f
            .split('/')
            .at(-1)!
            .replace(/_?\..*$/, '')}`,
      )
      .filter((p) => p !== '/index' && p !== '/services') // /services only redirects to the start page
    expect(pages.length).toBeGreaterThan(15)
    expect(pages.filter((p) => !appAt(p))).toEqual([])
  })

  it('leads to every section only once', () => {
    const all = APPS.flatMap((a) => a.sections.map((s) => s.to))
    expect(new Set(all).size).toBe(all.length)
  })

  it('counts what needs attention', () => {
    const s = { units: [{ active: 'failed' }, { active: 'active' }], smart: [{ level: 'ok' }, { level: 'critical' }], backup: { lastStatus: 'failed', stale: [{}, {}] } } as never
    expect(appBadge('units', s)).toBe(1)
    expect(appBadge('disks', s)).toBe(1)
    expect(appBadge('backups', s)).toBe(3)
    expect(appBadge('files', s)).toBe(0)
  })
})

describe('wallpaper', () => {
  it('the stored choice wins, anything else is the harbor', () => {
    for (const w of WALLPAPERS) expect(resolveWallpaper(w)).toBe(w)
    expect(resolveWallpaper(null)).toBe('harbor')
    expect(resolveWallpaper('beach')).toBe('harbor')
  })
})
