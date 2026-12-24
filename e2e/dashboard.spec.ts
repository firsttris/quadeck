import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'

const PASSWORD = 'e2e-password-123'

/** After a page load, before clicking a button: until React has hydrated, a click on it does nothing. */
async function hydrated(page: Page) {
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
}

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await hydrated(page)
}

/** Actions ask for the unlock first (in E2E: the Quadeck password). */
async function unlock(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Aktionen entsperren' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Passwort').fill(PASSWORD)
  await dialog.getByRole('button', { name: 'Entsperren' }).click()
  await expect(dialog).toBeHidden()
}

/** The part of the edit bar with wallpaper, icon size, hidden apps and the layout. */
async function openView(page: Page) {
  const button = page.getByRole('button', { name: 'Ansicht', exact: true })
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
}

async function resetLayout(page: Page) {
  await openView(page)
  await page.getByRole('button', { name: 'Auf Auto-Layout zurücksetzen' }).click()
}

// Outside the serial block: a retry repeats that whole block, and the setup only works once per server.
test('first start: setup with token, then the dashboard is filled', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/setup/)
  await page.getByLabel('Setup-Token').fill('wrong-token')
  await page.getByLabel('Neues Passwort (mind. 10 Zeichen)').fill(PASSWORD)
  await page.getByLabel('Passwort wiederholen').fill(PASSWORD)
  await page.getByRole('button', { name: 'Passwort festlegen' }).click()
  await expect(page.getByRole('alert')).toHaveText('Setup-Token ist falsch')

  const token = readFileSync('.e2e-data/setup-token', 'utf8').trim()
  await page.getByLabel('Setup-Token').fill(token)
  await page.getByRole('button', { name: 'Passwort festlegen' }).click()
  await expect(page).toHaveURL('/')

  // no visible title: the page starts with the widgets (the heading is there for screen readers)
  await expect(page.getByRole('heading', { name: 'Start', level: 1 })).toHaveCount(1)
  // the top bar has the host
  await expect(page.getByRole('banner').getByRole('link', { name: /nas-01/ })).toBeVisible()
  await expect(page.getByRole('banner').getByRole('button', { name: 'Anpassen' })).toBeVisible()
  // failed services are not on the page, only counted in the dock
  await expect(page.locator('main').getByText('OOM-Kill')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Dock' }).getByRole('link', { name: 'Dienste' }).locator('.dock-badge')).toHaveText(/^[1-9]/)
  // Services discovered from Caddy and matched to containers
  const tiles = page.getByTestId('service-tile')
  await expect(tiles.filter({ hasText: 'Jellyfin' })).toHaveAttribute('href', 'https://jellyfin.home.example')
  await expect(tiles.filter({ hasText: 'Home Assistant' })).toBeVisible()
  await expect(tiles.filter({ hasText: 'qBittorrent' })).toHaveAttribute('href', 'https://qbt.home.example')
  // Disks, gauges; the container table is gone (containers live on the units page)
  await expect(page.getByRole('region', { name: 'Container' })).toHaveCount(0)
  await expect(page.getByTestId('disk')).toHaveCount(5)
  // Shares from smb.conf (printers/homes skipped) and /etc/exports
  await expect(page.getByTestId('share')).toHaveCount(4)
  await expect(page.getByTestId('share').filter({ hasText: 'Fotos' })).toContainText('lesen/schreiben')
  await expect(page.getByTestId('gauge-cpu')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Nächste Timer' })).toContainText('podman-auto-update.timer')
})

test.describe
  .serial('Quadeck', () => {
    test('the setup page is closed once a password exists', async ({ page }) => {
      await page.goto('/setup')
      await expect(page).toHaveURL('/login')
    })

    test('a click before the page is interactive never submits the password natively', async ({ page }) => {
      // Slow client bundle (busy CI runner): the button must wait for React, otherwise the
      // browser submits the form itself and the password ends up in the URL.
      await page.route('**/*.js', async (r) => {
        await new Promise((res) => setTimeout(res, 1500))
        await r.continue()
      })
      await page.goto('/login', { waitUntil: 'commit' })
      await page.getByLabel('Passwort').fill(PASSWORD)
      await page.getByRole('button', { name: 'Anmelden' }).click()
      await expect(page).toHaveURL('/')
      expect(page.url()).not.toContain('password')
    })

    test('wrong password is rejected; logout ends the session', async ({ page }) => {
      await page.goto('/login')
      await page.getByLabel('Passwort').fill('nope-nope-nope')
      await page.getByRole('button', { name: 'Anmelden' }).click()
      await expect(page.getByRole('alert')).toHaveText('Passwort ist falsch')
      await login(page)
      await page.goto('/settings?tab=account')
      await hydrated(page)
      await page.getByRole('button', { name: 'Abmelden' }).click()
      await expect(page).toHaveURL('/login')
      await page.goto('/units')
      await expect(page).toHaveURL('/login')
    })

    test('login scene: a container ship is loaded, a wrong password shakes; still and fully loaded with reduced motion', async ({ page, browser }) => {
      await page.goto('/login')
      const ship = page.locator('svg.auth-ship')
      await expect(ship).toHaveAttribute('aria-hidden', 'true') // decoration only
      await expect(ship.locator('.auth-box')).toHaveCount(11)
      expect(
        await ship
          .locator('.auth-box')
          .last()
          .evaluate((el) => getComputedStyle(el).animationName),
      ).toBe('auth-load')
      expect(await page.locator('.auth-card').evaluate((el) => getComputedStyle(el).animationName)).toBe('auth-card-in')
      for (const attempt of [1, 2]) {
        await page.getByLabel('Passwort').fill(`wrong-${attempt}`)
        await page.getByRole('button', { name: 'Anmelden' }).click()
        const alert = page.getByRole('alert')
        await expect(alert).toHaveText('Passwort ist falsch')
        expect(await alert.evaluate((el) => getComputedStyle(el).animationName)).toBe('auth-shake')
      }

      const ctx = await browser.newContext({ reducedMotion: 'reduce' })
      const still = await ctx.newPage()
      await still.goto('/login')
      const boxes = still.locator('svg.auth-ship .auth-box')
      await expect(boxes).toHaveCount(11)
      for (const el of await boxes.all()) {
        expect(await el.evaluate((b) => [getComputedStyle(b).animationName, getComputedStyle(b).opacity])).toEqual(['none', '1'])
      }
      expect(await still.locator('.auth-hull').evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
      await ctx.close()
    })

    test('privileged actions are locked until unlocked with the password; the lock runs out and can be set again', async ({ page }) => {
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      const state = await page.evaluate(() => fetch('/api/unlock').then((r) => r.json()))
      expect(state).toMatchObject({ mode: 'quadeck', until: null })
      await page.getByRole('button', { name: /Gesperrt/ }).click()
      const dialog = page.getByRole('dialog', { name: 'Aktionen entsperren' })
      await dialog.getByLabel('Passwort').fill('falsch-falsch')
      await dialog.getByRole('button', { name: 'Entsperren' }).click()
      await expect(dialog.getByRole('alert')).toHaveText('Passwort ist falsch')
      await dialog.getByLabel('Passwort').fill(PASSWORD)
      await dialog.getByRole('button', { name: 'Entsperren' }).click()
      await expect(page.getByRole('button', { name: /Entsperrt, noch 1[45]:/ })).toBeVisible()
      // Lock again
      await page.getByRole('button', { name: /Entsperrt/ }).click()
      await expect(page.getByRole('button', { name: /Gesperrt/ })).toBeVisible()
    })

    test('cancelling the unlock leaves everything as it is', async ({ page }) => {
      await login(page)
      await page.goto('/units')
      await hydrated(page)
      await page.getByRole('button', { name: 'Aktionen für caddy.service' }).click()
      await page.getByRole('menuitem', { name: 'Stoppen …' }).click()
      const dialog = page.getByRole('dialog', { name: 'Aktionen entsperren' })
      await dialog.getByRole('button', { name: 'Abbrechen' }).click()
      await expect(dialog).toBeHidden()
      await expect(page.getByRole('dialog')).toHaveCount(0) // no confirmation, no action
      await expect(page.getByTestId('unit-row').filter({ hasText: 'docker.io/library/caddy' })).toContainText('läuft')
    })

    test('restart a failed unit from the services page goes through systemd after confirmation', async ({ page }) => {
      await login(page)
      await page.goto('/units?filter=failed')
      await hydrated(page)
      const row = page.getByTestId('unit-row').filter({ hasText: 'immich-ml' })
      await expect(row).toContainText('OOM-Kill: Speicherlimit MemoryMax=2G erreicht')
      await row.getByRole('button', { name: 'immich-ml.service neu starten' }).click()
      await unlock(page)
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText('systemctl restart immich-ml.service')
      await dialog.getByRole('button', { name: 'Neu starten' }).click()
      await expect(page.getByRole('status')).toContainText('immich-ml.service neu gestartet (systemctl restart)')
      await expect(row).toHaveCount(0) // pushed via SSE
    })

    test('container with Quadlet unit is stopped via systemd, container without unit via Podman', async ({ page }) => {
      await login(page)
      await page.getByRole('navigation', { name: 'Dock' }).getByRole('link', { name: 'Dienste' }).click()
      await page
        .getByRole('group', { name: 'Filter' })
        .getByRole('link', { name: /Container/ })
        .click()
      await expect(page.getByRole('group', { name: 'Filter' }).getByRole('link', { name: /Container/ })).toHaveAttribute('aria-current', 'page')
      // the Quadlet row carries the container's health and CPU
      const jf = page.getByTestId('unit-row').filter({ hasText: 'docker.io/jellyfin' })
      await expect(jf).toContainText('gesund')
      await expect(jf).toContainText('12 %')
      await expect(page.getByTestId('unit-row').filter({ hasText: 'scratch' })).toContainText('ohne Unit')
      await page.getByRole('button', { name: 'Aktionen für scratch' }).click()
      await page.getByRole('menuitem', { name: 'Stoppen …' }).click()
      await unlock(page)
      await expect(page.getByRole('dialog')).toContainText('Podman-API: stop scratch')
      await page.getByRole('dialog').getByRole('button', { name: 'Stoppen' }).click()
      await expect(page.getByRole('status')).toContainText('scratch gestoppt (Podman-API)')
      await expect(page.getByRole('button', { name: 'scratch starten' })).toBeVisible()

      await page.getByRole('button', { name: 'Aktionen für jellyfin.service' }).click()
      await page.getByRole('menuitem', { name: 'Stoppen …' }).click()
      await expect(page.getByRole('dialog')).toContainText('systemctl stop jellyfin.service')
      await page.getByRole('dialog').getByRole('button', { name: 'Abbrechen' }).click()
      await expect(page.getByRole('dialog')).toBeHidden()
    })

    test('phone: four apps in the dock, the others on the start page; the window has its sections and closes to the start page', async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 780 })
      await login(page)
      const dock = page.getByRole('navigation', { name: 'Dock' })
      await expect(dock.getByRole('link')).toHaveText(['Dateien', /^Dienste/, /^Festplatten/, /^Backups/])
      for (const [name, url] of [
        ['Updates', /\/system/],
        ['Netzwerk', /\/network/],
        ['Terminal', /\/terminal/],
        ['Einstellungen', /\/settings/],
      ] as const) {
        await page.getByRole('main').getByRole('link', { name, exact: true }).click()
        await expect(page).toHaveURL(url)
        await page.getByRole('link', { name: `${name} schließen` }).click()
        await expect(page).toHaveURL('/')
      }
      for (const link of await dock.getByRole('link').all()) await expect(link).toBeInViewport({ ratio: 1 })
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
      await expect(page.getByRole('banner').getByRole('link', { name: /nas-01/ })).toBeInViewport()
      await dock.getByRole('link', { name: 'Dateien' }).click()
      await expect(page).toHaveURL(/\/files/)
      await expect(dock.getByRole('link', { name: 'Dateien' })).toHaveAttribute('aria-current', 'page')
      await page.getByRole('navigation', { name: 'Dateien' }).getByRole('link', { name: 'Freigaben' }).click()
      await expect(page).toHaveURL('/shares')
      await expect(dock.getByRole('link', { name: 'Dateien' })).toHaveAttribute('aria-current', 'page') // still the same app
      await page.getByRole('link', { name: 'Dateien schließen' }).click()
      await expect(page).toHaveURL('/')
    })

    test('every page belongs to an app and one of its sections, none is out of reach', async ({ page }) => {
      await login(page)
      const pages: [path: string, app: string, section?: string][] = [
        ['/files', 'Dateien', 'Dateien'],
        ['/shares', 'Dateien', 'Freigaben'],
        ['/units', 'Dienste', 'Dienste'],
        ['/units/jellyfin', 'Dienste', 'Dienste'],
        ['/quadlets', 'Dienste', 'Dienste'],
        ['/podman', 'Dienste', 'Podman'],
        ['/journal', 'Dienste', 'Journal'],
        ['/disks', 'Festplatten'],
        ['/backups', 'Backups'],
        ['/system', 'Updates'],
        ['/network', 'Netzwerk', 'Netzwerk'],
        ['/proxy', 'Netzwerk', 'Reverse Proxy'],
        ['/terminal', 'Terminal'],
        ['/settings', 'Einstellungen', 'Allgemein'],
        ['/notifications', 'Einstellungen', 'Benachrichtigungen'],
        ['/users', 'Einstellungen', 'Zugang'],
        ['/ssh', 'Einstellungen', 'Zugang'],
        ['/hardware', 'Einstellungen', 'Hardware'],
      ]
      for (const [path, app, section] of pages) {
        await page.goto(path)
        await expect(page.getByRole('navigation', { name: 'Dock' }).locator('[aria-current=page]'), path).toContainText(app)
        if (section) await expect(page.locator('.window-sections [aria-current=page]'), path).toHaveText(section)
        await expect(page.getByRole('heading', { level: 1 }), path).toHaveCount(1)
      }
    })

    for (const [device, size] of [
      ['desktop', { width: 1280, height: 900 }],
      ['phone', { width: 390, height: 844 }],
    ] as const)
      test(`${device}: every app is laid out the same, nothing jumps when you switch, nothing is wider than the screen`, async ({ page }) => {
        test.slow() // 17 pages
        await page.setViewportSize(size)
        await page.emulateMedia({ reducedMotion: 'reduce' }) // no growing window while measuring
        const top = device === 'desktop' ? 17 : 0 // from 1280 px on: the window's gap to the top bar and its border
        await login(page)
        for (const path of [
          '/files',
          '/shares',
          '/units',
          '/quadlets',
          '/podman',
          '/journal',
          '/disks',
          '/backups',
          '/system',
          '/network',
          '/proxy',
          '/terminal',
          '/settings',
          '/notifications',
          '/users',
          '/ssh',
          '/hardware',
        ]) {
          await page.goto(path)
          // header, first row (tabs, way back or the content itself) and the content below the row
          const content = 173 + top
          const measure = () =>
            page.evaluate((content) => {
              const top = (el?: Element | null) => (el ? Math.round(el.getBoundingClientRect().top) : undefined)
              const bar = document.querySelector('.window .pagebar')
              return {
                head: top(document.querySelector('.window-head')),
                row: top(document.querySelector('.window .page > :not(h1)')),
                content: bar ? top(bar.nextElementSibling) : content,
                wider: document.documentElement.scrollWidth > innerWidth,
              }
            }, content)
          await expect.poll(measure, { message: path }).toEqual({ head: 52 + top, row: 116 + top, content, wider: false })
        }
      })

    test('files and journal reach down to the dock; on a phone a journal line is as wide as the screen', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await login(page)
      for (const [path, what] of [
        ['/files', page.getByRole('region', { name: 'Ordnerinhalt' })],
        ['/journal', page.getByTestId('journal')],
      ] as const) {
        await page.goto(path)
        const dock = (await page.getByRole('navigation', { name: 'Dock' }).boundingBox())!
        await expect.poll(async () => dock.y - (await what.evaluate((el) => el.getBoundingClientRect().bottom)), { message: path }).toBeLessThan(60)
      }
      await page.goto('/journal')
      const line = page.getByTestId('journal').locator('.jl .m').first()
      await expect.poll(async () => (await line.boundingBox())?.width ?? 0).toBeGreaterThan(280)
    })

    test('wallpaper: chosen in the settings or while customizing, kept per browser', async ({ page }) => {
      await login(page)
      const html = page.locator('html')
      await expect(html).toHaveAttribute('data-wallpaper', 'harbor')
      await page.getByRole('button', { name: 'Anpassen', exact: true }).click()
      await openView(page)
      await page.getByRole('radiogroup', { name: 'Hintergrund' }).getByRole('radio', { name: 'Berge' }).click()
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
      await page.goto('/settings')
      await expect(html).toHaveAttribute('data-wallpaper', 'mountains')
      expect(await page.locator('.wallpaper').evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('/wallpapers/mountains.svg')
      expect((await page.request.get('/wallpapers/mountains.svg')).headers()['content-type']).toContain('image/svg+xml')
      const group = page.getByRole('radiogroup', { name: 'Hintergrund' })
      await expect(group.getByRole('radio', { name: 'Berge' })).toHaveAttribute('aria-checked', 'true') // hydrated
      await group.getByRole('radio', { name: 'Hafen' }).click()
      await expect(html).toHaveAttribute('data-wallpaper', 'harbor')
    })

    test('wallpaper: a picture of my own, replaced, chosen in another browser, deleted', async ({ page, browser, baseURL }) => {
      await login(page)
      await page.goto('/settings')
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      const html = page.locator('html')
      const group = page.getByRole('radiogroup', { name: 'Hintergrund' })
      await expect(group.getByRole('radio')).toHaveCount(3)
      /** A picture in one color, larger than any screen. */
      const picture = async (color: string) =>
        Buffer.from(
          await page.evaluate((c) => {
            const el = document.createElement('canvas')
            el.width = 5000
            el.height = 2500
            const g = el.getContext('2d')!
            g.fillStyle = c
            g.fillRect(0, 0, 5000, 2500)
            return el.toDataURL('image/png').split(',')[1]!
          }, color),
          'base64',
        )
      const choose = async (button: string, name: string, buffer: Buffer) => {
        const chooser = page.waitForEvent('filechooser')
        await page.getByRole('button', { name: button }).click()
        await (await chooser).setFiles({ name, mimeType: 'image/png', buffer })
      }
      /** Size and color of the picture that is shown behind the page. */
      const shown = () =>
        page.locator('.wallpaper').evaluate(async (el) => {
          const img = new Image()
          img.src = /url\("(.*?)"\)/.exec(getComputedStyle(el).backgroundImage)![1]!
          await img.decode()
          const c = document.createElement('canvas')
          const g = c.getContext('2d')!
          g.drawImage(img, 0, 0)
          const [r, , b] = g.getImageData(5, 5, 1, 1).data
          return `${img.naturalWidth}x${img.naturalHeight} ${r! > b! ? 'red' : 'blue'}`
        })
      await choose('Eigenes Bild …', 'red.png', await picture('red'))
      await expect(html).toHaveAttribute('data-wallpaper', 'own')
      expect(await shown()).toBe('3840x1920 red')
      await choose('Anderes Bild …', 'blue.png', await picture('blue'))
      await expect.poll(shown).toBe('3840x1920 blue')
      await choose('Anderes Bild …', 'notes.png', Buffer.from('no picture'))
      await expect(page.getByText('Das ist kein Bild')).toBeVisible()
      await page.reload()
      await expect(group.getByRole('radio', { name: 'Eigenes Bild' })).toHaveAttribute('aria-checked', 'true')
      expect(await shown()).toBe('3840x1920 blue')

      const other = await browser.newContext({ baseURL, locale: 'de-DE' })
      expect((await other.request.get('/api/wallpaper')).status()).toBe(401)
      const second = await other.newPage()
      await login(second)
      await expect(second.locator('html')).toHaveAttribute('data-wallpaper', 'harbor')
      await second.getByRole('img', { name: 'live verbunden' }).waitFor()
      await second.mouse.click(600, 480, { button: 'right' })
      await second.getByRole('menuitemcheckbox', { name: 'Eigenes Bild', exact: true }).click()
      await expect(second.locator('html')).toHaveAttribute('data-wallpaper', 'own')
      await other.close()

      await page.getByRole('button', { name: 'Eigenes Bild löschen' }).click()
      await expect(html).toHaveAttribute('data-wallpaper', 'harbor')
      await expect(group.getByRole('radio')).toHaveCount(3)
    })

    test('wallpaper: deleting my picture leaves another choice alone, and a browser that shows it gets one that exists', async ({ page, browser, baseURL }) => {
      await login(page)
      const upload = async () => {
        const chooser = page.waitForEvent('filechooser')
        await page.getByRole('button', { name: 'Eigenes Bild …' }).click()
        const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
        await (await chooser).setFiles({ name: 'dot.png', mimeType: 'image/png', buffer })
        await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'own')
      }
      await page.goto('/settings')
      await hydrated(page)
      await upload()
      const other = await browser.newContext({ baseURL, locale: 'de-DE' })
      const second = await other.newPage()
      await login(second)
      await second.goto('/settings')
      await hydrated(second)
      await second.getByRole('radio', { name: 'Eigenes Bild' }).click()

      await page.getByRole('radio', { name: 'Ruhig' }).click()
      await page.getByRole('button', { name: 'Eigenes Bild löschen' }).click()
      await expect(page.getByRole('radio', { name: 'Eigenes Bild' })).toHaveCount(0)
      await expect.soft(page.locator('html')).toHaveAttribute('data-wallpaper', 'calm')

      await second.reload()
      await expect.soft(second.locator('html')).toHaveAttribute('data-wallpaper', 'harbor')
      await expect.soft(second.getByRole('radiogroup', { name: 'Hintergrund' }).getByRole('radio', { checked: true })).toHaveCount(1)
      await other.close()
    })

    test('add and remove a manual link', async ({ page }) => {
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor() // hydrated: a click before that opens nothing
      await page.getByRole('button', { name: 'Anpassen', exact: true }).click()
      await page.getByRole('button', { name: 'Link hinzufügen' }).click()
      const dialog = page.getByRole('dialog', { name: 'Link hinzufügen' })
      await dialog.getByLabel('Name').fill('Router')
      await dialog.getByLabel('URL').fill('http://192.168.1.1')
      await dialog.getByLabel('Icon suchen').fill('openwrt') // the icon can be chosen right away, not only when editing
      await dialog.getByLabel('Erreichbarkeit alle 60 s prüfen').uncheck()
      await dialog.getByRole('button', { name: 'Hinzufügen' }).click()
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
      const tile = page.getByTestId('service-tile').filter({ hasText: 'Router' })
      await expect(tile).toHaveAttribute('href', 'http://192.168.1.1/')
      await expect(tile.locator('[data-icon]')).toHaveAttribute('data-icon', 'openwrt') // offline the image itself falls back to a glyph
      await expect(page.getByTitle('manuell angelegt')).toBeVisible() // the group's origin, on hover

      await tile.click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Link entfernen …' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Entfernen' }).click()
      await expect(tile).toHaveCount(0)
    })

    test('edit the layout: resize a widget, hide and restore a card, persists across reloads, reset', async ({ page }) => {
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor() // hydrated, grid measured
      const tile = page.getByTestId('grid-item-storage')
      await expect(tile.locator('.react-resizable-handle')).toBeHidden() // not editable outside edit mode

      await page.keyboard.press('e')
      await expect(page.getByRole('banner').getByRole('button', { name: 'Fertig' })).toBeVisible()
      // Make the storage widget narrower and taller (scrolled into view, so the mouse reaches the handle)
      await tile.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(300) // let the grid finish its transition
      const before = (await tile.boundingBox())!
      const handle = (await tile.locator('.react-resizable-handle').boundingBox())!
      await page.mouse.move(handle.x + 4, handle.y + 4)
      await page.mouse.down()
      await page.mouse.move(handle.x - before.width / 2, handle.y + 80, { steps: 12 })
      await page.mouse.up()
      // Remove the timers card
      await page.getByRole('button', { name: 'Nächste Timer entfernen' }).click()
      await expect(page.getByRole('region', { name: 'Nächste Timer' })).toHaveCount(0)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()

      await page.reload()
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      const size = async (dim: 'width' | 'height') => (await tile.boundingBox())![dim]
      await expect.poll(() => size('width')).toBeLessThan(before.width * 0.6)
      await expect.poll(() => size('height')).toBeGreaterThan(before.height + 30)
      await expect(page.getByRole('region', { name: 'Nächste Timer' })).toHaveCount(0)
      // In view mode tiles are links again
      await expect(page.getByTestId('service-tile').filter({ hasText: 'Jellyfin' })).toHaveAttribute('href', 'https://jellyfin.home.example')

      await page.getByRole('button', { name: 'Anpassen' }).click()
      // back from the catalog
      await page.getByRole('button', { name: 'Widget hinzufügen' }).first().click()
      const catalog = page.getByRole('dialog', { name: 'Widget hinzufügen' })
      await catalog.getByRole('button', { name: 'Nächste Timer hinzufügen' }).click()
      await expect(catalog).toBeHidden()
      await expect(page.getByRole('region', { name: 'Nächste Timer' })).toBeVisible()
      await resetLayout(page)
      await expect(page.getByRole('status').filter({ hasText: 'Auto-Layout wiederhergestellt' })).toBeVisible()
      await expect.poll(async () => Math.abs((await size('width')) - before.width)).toBeLessThan(2)
    })

    test('widget catalog: what is there, add a note, write, edit, remove; it stays across reloads', async ({ page }) => {
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      await page.getByRole('button', { name: 'Anpassen', exact: true }).click()
      await page.getByRole('button', { name: 'Widget hinzufügen' }).first().click()
      const catalog = page.getByRole('dialog', { name: 'Widget hinzufügen' })
      // built-in cards that are shown can't be added twice
      await expect(catalog.getByRole('button', { name: 'CPU hinzufügen' })).toBeDisabled()
      await expect(catalog.getByTestId('catalog-entry').filter({ has: page.getByText('CPU', { exact: true }) })).toContainText('auf dem Dashboard')
      // categories and search
      await catalog.getByRole('button', { name: 'Sonstiges' }).click()
      await expect(catalog.getByTestId('catalog-entry')).toHaveCount(4) // note, notifications, link group, plugin
      await catalog.getByRole('button', { name: 'Alle' }).click()
      await catalog.getByRole('searchbox', { name: 'Suchen …' }).fill('wartung')
      await expect(catalog.getByTestId('catalog-entry')).toHaveCount(1)
      await expect(catalog.getByTestId('catalog-entry')).toContainText('MEHRFACH')

      await catalog.getByRole('button', { name: 'Notiz hinzufügen' }).click()
      const dialog = page.getByRole('dialog', { name: 'Notiz bearbeiten' })
      await dialog.getByLabel('Überschrift (optional)').fill('Gäste-WLAN')
      await dialog.getByLabel('Text').fill('Passwort steht im Vaultwarden\nhttps://vault.home.example')
      await dialog.getByRole('button', { name: 'Speichern' }).click()
      await expect(dialog).toBeHidden()
      const note = page.getByRole('region', { name: 'Gäste-WLAN' })
      await expect(note).toContainText('Passwort steht im Vaultwarden')
      await expect(note.getByRole('link', { name: 'https://vault.home.example' })).toHaveAttribute('href', 'https://vault.home.example')
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()

      await page.reload()
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      await expect(page.getByRole('region', { name: 'Gäste-WLAN' })).toContainText('Vaultwarden')
      // edit from view mode with the pencil
      await page.getByRole('button', { name: 'Gäste-WLAN bearbeiten' }).click()
      await page.getByRole('dialog', { name: 'Notiz bearbeiten' }).getByLabel('Text').fill('Neues Passwort ab Montag')
      await page.getByRole('dialog', { name: 'Notiz bearbeiten' }).getByRole('button', { name: 'Speichern' }).click()
      await expect(page.getByRole('region', { name: 'Gäste-WLAN' })).toContainText('Neues Passwort ab Montag')

      // removing a note with text asks first
      await page.getByRole('button', { name: 'Anpassen', exact: true }).click()
      await page.getByRole('button', { name: 'Gäste-WLAN entfernen' }).click()
      const confirm = page.getByRole('dialog', { name: 'Gäste-WLAN entfernen?' })
      await expect(confirm.getByRole('button', { name: 'Abbrechen' })).toBeFocused()
      await confirm.getByRole('button', { name: 'Entfernen' }).click()
      await expect(page.getByRole('region', { name: 'Gäste-WLAN' })).toHaveCount(0)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
      await page.reload()
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      await expect(page.getByTestId('note-widget')).toHaveCount(0)
    })

    test('widgets from Quadeck data: starter widgets of a fresh install, a disk, the busiest containers, notifications', async ({ page }) => {
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      // the demo database is new: Updates and Backups are there from the start
      const updates = page.getByTestId('updates-widget')
      await expect(updates).toContainText('Systempakete')
      await expect(updates.getByRole('link', { name: 'Zu den Updates' })).toHaveAttribute('href', '/system')
      await expect(updates.getByRole('link', { name: /Container-Images/ })).toHaveAttribute('href', '/system?tab=containers')
      await expect(updates.getByRole('link', { name: /Quadeck \d+\.\d+\.\d+ verfügbar/ })).toHaveAttribute('href', '/system')
      await expect(page.getByTestId('backups-widget')).toContainText('Server-Backup')

      await page.getByRole('button', { name: 'Anpassen', exact: true }).click()
      const open = async () => {
        await page.getByRole('button', { name: 'Widget hinzufügen' }).first().click()
        return page.getByRole('dialog', { name: 'Widget hinzufügen' })
      }
      // single widgets that are there can't be added again
      let catalog = await open()
      await expect(catalog.getByRole('button', { name: 'Updates hinzufügen' })).toBeDisabled()

      // a disk asks which one
      await catalog.getByRole('button', { name: 'Festplatte hinzufügen' }).click()
      const settings = page.getByRole('dialog', { name: 'Festplatte einstellen' })
      await settings.getByLabel('Einhängepunkt').selectOption('/mnt/disk1')
      await settings.getByRole('button', { name: 'Speichern' }).click()
      const disk = page.getByRole('region', { name: 'Festplatte · /mnt/disk1' })
      await expect(disk).toContainText('xfs')
      await expect(disk.getByRole('meter', { name: '/mnt/disk1' })).toBeVisible()

      // the busiest containers, switched to CPU with ⚙
      catalog = await open()
      await catalog.getByRole('button', { name: 'Container-Top hinzufügen' }).click()
      await expect(page.getByRole('region', { name: 'Container-Top · RAM' })).toBeVisible()
      await page.getByRole('button', { name: 'Container-Top · RAM einstellen' }).click()
      await page.getByRole('dialog', { name: 'Container-Top einstellen' }).getByRole('radio', { name: 'CPU' }).check()
      await page.getByRole('dialog', { name: 'Container-Top einstellen' }).getByRole('button', { name: 'Speichern' }).click()
      const top = page.getByRole('region', { name: 'Container-Top · CPU' })
      await expect(top).toBeVisible()
      await expect.poll(async () => top.locator('.font-mono').count()).toBeGreaterThan(0)

      catalog = await open()
      await catalog.getByRole('button', { name: 'Meldungen hinzufügen', exact: true }).click()
      await expect(page.getByTestId('alerts-widget')).toBeVisible()

      // gone again (empty widgets go without asking)
      for (const name of ['Festplatte · /mnt/disk1', 'Container-Top · CPU', 'Meldungen']) await page.getByRole('button', { name: `${name} entfernen`, exact: true }).click()
      await expect(page.getByTestId('disk-widget')).toHaveCount(0)
      await expect(page.getByTestId('containers-widget')).toHaveCount(0)
      await expect(page.getByTestId('alerts-widget')).toHaveCount(0)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('more widgets: one service with its buttons, a link group, network devices, speed test, logins', async ({ page }) => {
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      await page.getByRole('button', { name: 'Anpassen', exact: true }).click()
      const add = async (name: string) => {
        await page.getByRole('button', { name: 'Widget hinzufügen' }).first().click()
        await page
          .getByRole('dialog', { name: 'Widget hinzufügen' })
          .getByRole('button', { name: `${name} hinzufügen`, exact: true })
          .click()
      }

      // a service: which unit is asked right away
      await add('Dienst')
      const svc = page.getByRole('dialog', { name: 'Dienst einstellen' })
      await svc.getByLabel('Unit').selectOption('jellyfin.service')
      await svc.getByRole('button', { name: 'Speichern' }).click()
      const jelly = page.getByRole('region', { name: 'jellyfin' })
      await expect(jelly).toContainText('läuft')
      await expect(jelly.getByRole('button', { name: 'Neu starten' })).toBeVisible()
      await expect(jelly).toContainText('gesund')
      await expect(jelly.getByRole('link', { name: 'Protokoll' })).toHaveAttribute('href', '/units/jellyfin?tab=log')

      // a link group: only http(s), an empty row is fine
      await add('Linkgruppe')
      const links = page.getByRole('dialog', { name: 'Linkgruppe einstellen' })
      await links.getByLabel('Überschrift (optional)').fill('Heimnetz')
      await links.getByLabel('Name 1').fill('Fritzbox')
      await links.getByLabel('Adresse 1').fill('javascript:alert(1)')
      await expect(links).toContainText('Link 1: Name und eine http(s)-Adresse angeben.')
      await expect(links.getByRole('button', { name: 'Speichern' })).toBeDisabled()
      await links.getByLabel('Adresse 1').fill('http://192.168.1.1')
      await links.getByRole('button', { name: 'Link hinzufügen' }).click()
      await links.getByRole('button', { name: 'Speichern' }).click()
      const group = page.getByRole('region', { name: 'Heimnetz' })
      await expect(group.getByRole('link', { name: /Fritzbox/ })).toHaveAttribute('href', 'http://192.168.1.1')

      await add('Netzwerkgeräte')
      await expect(page.getByTestId('devices-widget')).toContainText('Geräten online')
      await add('Speedtest')
      await expect(page.getByTestId('speed-widget')).toBeVisible()
      await add('Anmeldungen')
      await expect(page.getByTestId('logins-widget').getByRole('link', { name: 'Zu SSH' })).toBeVisible()

      for (const name of ['jellyfin', 'Netzwerkgeräte', 'Speedtest', 'Anmeldungen']) await page.getByRole('button', { name: `${name} entfernen`, exact: true }).click()
      // the link group has content: it asks
      await page.getByRole('button', { name: 'Heimnetz entfernen' }).click()
      await page.getByRole('dialog', { name: 'Heimnetz entfernen?' }).getByRole('button', { name: 'Entfernen' }).click()
      await expect(page.getByTestId('links-widget')).toHaveCount(0)
      await expect(page.getByTestId('service-widget')).toHaveCount(0)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('edit a service: rename, hide and restore, back to automatic', async ({ page }) => {
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      await page.getByRole('button', { name: 'Anpassen' }).click()
      await page.getByRole('button', { name: 'Jellyfin bearbeiten' }).click()
      const dialog = page.getByRole('dialog', { name: 'Jellyfin bearbeiten' })
      await dialog.getByLabel('Name').fill('Kino')
      await dialog.getByRole('button', { name: 'Speichern' }).click()
      await expect(dialog).toBeHidden()
      await expect(page.getByRole('button', { name: 'Kino bearbeiten' })).toBeVisible()

      // Hide via the dialog, bring it back from the edit bar
      await page.getByRole('button', { name: 'Kino bearbeiten' }).click()
      await page.getByRole('dialog').getByLabel('Ausblenden').check()
      await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click()
      await expect(page.getByRole('button', { name: 'Kino bearbeiten' })).toHaveCount(0)
      await openView(page)
      await page.getByRole('button', { name: 'Kino wieder anzeigen' }).click()
      await expect(page.getByRole('button', { name: 'Kino bearbeiten' })).toBeVisible()

      // Reset the override
      await page.getByRole('button', { name: 'Kino bearbeiten' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Auf automatisch zurücksetzen' }).click()
      await expect(page.getByRole('button', { name: 'Jellyfin bearbeiten' })).toBeVisible()
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
      await expect(page.getByTestId('service-tile').filter({ hasText: 'Jellyfin' })).toHaveAttribute('href', 'https://jellyfin.home.example')
    })

    test('edit mode: a tile is dragged into another group; outside edit mode nothing moves', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 1400 }) // both groups on screen: the page does not scroll while dragging
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      const groupOf = (testId: string) => page.getByTestId('tile-group').filter({ has: page.getByTestId(testId) })
      const from = await groupOf('grid-item-ct:jellyfin').getAttribute('aria-label')
      // Any tile of another group is the drop spot.
      const other = page
        .getByTestId('tile-group')
        .filter({ hasNot: page.getByTestId('grid-item-ct:jellyfin') })
        .first()
      const to = await other.getAttribute('aria-label')
      const spot = other.locator('[data-testid^="grid-item-"]').first()
      const drag = async () => {
        const tile = page.getByTestId('grid-item-ct:jellyfin')
        await tile.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await page.waitForTimeout(300)
        const a = (await tile.boundingBox())!
        await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
        await page.mouse.down()
        await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 20, { steps: 4 })
        const b = (await spot.boundingBox())! // the groups below may shift once the drag starts
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 20 })
      }
      // View mode: tiles are links, dragging does nothing.
      await drag()
      await page.mouse.up()
      await expect(groupOf('grid-item-ct:jellyfin')).toHaveAttribute('aria-label', from!)

      await page.getByRole('button', { name: 'Anpassen' }).click()
      await drag()
      await expect(page.getByRole('group', { name: to!, exact: true })).toHaveClass(/droptarget/) // drop target shown
      await page.mouse.up()
      await expect(page.getByRole('status').filter({ hasText: `Jellyfin nach ${to} verschoben` })).toBeVisible()
      await expect(groupOf('grid-item-ct:jellyfin')).toHaveAttribute('aria-label', to!)
      await expect(page.locator('.droptarget')).toHaveCount(0)

      // Back to automatic: the detected group again (the click right after a drag is ignored on purpose).
      await expect(async () => {
        await page.getByRole('button', { name: 'Jellyfin bearbeiten' }).click()
        await expect(page.getByRole('dialog', { name: 'Jellyfin bearbeiten' })).toBeVisible({ timeout: 1000 })
      }).toPass()
      await page.getByRole('dialog').getByRole('button', { name: 'Auf automatisch zurücksetzen' }).click()
      await expect(groupOf('grid-item-ct:jellyfin')).toHaveAttribute('aria-label', from!)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('edit mode: a dragged card or tile stays under the pointer with every move, not only from cell to cell', async ({ page }) => {
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      await page.getByRole('button', { name: 'Anpassen' }).click()
      for (const [id, handle] of [
        ['grid-item-ram', '.card-handle'],
        ['grid-item-ct:jellyfin', '.apptile'],
      ] as const) {
        const item = page.getByTestId(id)
        await item.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await page.waitForTimeout(300)
        const from = (await item.boundingBox())!
        const h = (await item.locator(handle).boundingBox())!
        const [x, y] = [h.x + h.width / 2, h.y + h.height / 2]
        await page.mouse.move(x, y)
        await page.mouse.down()
        // steps far smaller than a grid cell
        for (let d = 6; d <= 36; d += 6) {
          await page.mouse.move(x + d, y + d)
          await expect.poll(async () => Math.round((await item.boundingBox())!.x - from.x), { timeout: 1000 }).toBe(d)
        }
        await page.mouse.move(x, y)
        await page.mouse.up()
        await page.waitForTimeout(500)
      }
      await resetLayout(page)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('edit mode: a tile dragged past the edge of its group stays visible and changes nothing about the group', async ({ playwright, baseURL }) => {
      // Real scrollbars take up width; Playwright hides them by default.
      const browser = await playwright.chromium.launch({ executablePath: process.env.CHROMIUM_PATH, ignoreDefaultArgs: ['--hide-scrollbars'] })
      try {
        const page = await browser.newPage({ baseURL, locale: 'de-DE', viewport: { width: 1144, height: 1400 } })
        await login(page)
        await page.getByRole('button', { name: 'Anpassen' }).click()
        const tile = page.getByTestId('grid-item-ct:qbittorrent')
        const group = page.getByTestId('tile-group').filter({ has: tile })
        const grid = group.locator('[data-breakpoint]')
        const room = () => group.evaluate((el) => [el.clientWidth, el.clientHeight, el.querySelector<HTMLElement>('[data-breakpoint]')!.dataset.breakpoint])
        await page.waitForTimeout(400) // blocks in place
        const before = await room()
        const a = (await tile.boundingBox())!
        const g = (await grid.boundingBox())!
        const [x, y] = [a.x + a.width / 2, a.y + a.height / 2]
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(g.x + g.width / 2, g.y + g.height + 200, { steps: 10 }) // over the bare desktop below
        expect(await room()).toEqual(before)
        // nothing clips it: it is what lies under the pointer
        expect(await page.evaluate(([px, py]) => !!document.elementFromPoint(px!, py!)?.closest('[data-app="ct:qbittorrent"]'), [g.x + g.width / 2, g.y + g.height + 200])).toBe(true)
        // back into its group, last column
        await page.mouse.move(g.x + g.width - a.width / 2, a.y + a.height / 2, { steps: 10 })
        const saved = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/layout'))
        await page.mouse.up()
        const { breakpoint, items } = (await saved).postDataJSON()
        expect(breakpoint).toBe(before[2])
        expect(items.find((it: { i: string }) => it.i === 'ct:qbittorrent').x).toBe(3) // four columns
        await resetLayout(page)
        await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
      } finally {
        await browser.close()
      }
    })

    test('a group is at least as tall as its tiles: one scrollbar for the page, it can be pulled taller, not lower', async ({ page }) => {
      await login(page)
      const group = page.getByTestId('grid-item-group:Media & Downloads')
      const innerOverflow = () => group.locator('.grid-item-scroll').evaluate((el) => el.scrollHeight - el.clientHeight)
      const still = () => group.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished))).then(() => {}) // it glides to its size
      await expect.poll(innerOverflow).toBeLessThanOrEqual(1)
      await page.getByRole('button', { name: 'Anpassen' }).click()
      // the group's own handles (the tiles inside have their own corner handles)
      await expect(group.locator(':scope > .react-resizable-handle-e')).toHaveCount(1)
      // the corner handle like on every widget
      const corner = group.locator(':scope > .react-resizable-handle-se')
      await expect(corner).toHaveCount(1)
      const pull = async (dy: number) => {
        await still()
        const h = (await corner.boundingBox())!
        await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
        await page.mouse.down()
        await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + dy, { steps: 8 })
        await page.mouse.up()
        await still()
        return (await group.boundingBox())!
      }
      await still()
      const before = (await group.boundingBox())!
      const taller = await pull(150)
      expect(taller.height).toBeGreaterThan(before.height + 100)
      expect(Math.abs(taller.width - before.width)).toBeLessThanOrEqual(1)
      await expect.poll(innerOverflow).toBeLessThanOrEqual(1)
      const after = await pull(-280)
      expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1)
      expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(1)
      // Bigger icons fill the same rows: nothing on the desktop moves, and no name or icon leaves its tile.
      await openView(page)
      await page.getByRole('radio', { name: 'Groß' }).click()
      await expect(group.locator('[data-size="lg"]').first()).toBeVisible()
      await still()
      expect((await group.boundingBox())!.height).toBe(before.height)
      const outside = () =>
        group.locator('[data-app]').evaluateAll((all) =>
          all.flatMap((el) => {
            const r = el.getBoundingClientRect()
            return [...el.querySelectorAll('[data-size], .truncate')]
              .filter((x) => x.getBoundingClientRect().bottom > r.bottom + 0.5 || x.getBoundingClientRect().top < r.top - 0.5)
              .map((x) => x.textContent)
          }),
        )
      expect(await outside()).toEqual([])
      await expect.poll(innerOverflow).toBeLessThanOrEqual(1)
      await resetLayout(page)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('customizing moves nothing: every group and widget keeps its place and size', async ({ page }) => {
      await login(page)
      await expect(page.getByTestId('backups-widget')).toContainText('Server-Backup') // loaded, has its final height
      await page.waitForTimeout(500)
      const places = () =>
        page
          .locator('.desktop > [data-breakpoint] > div > .grid-item')
          .evaluateAll((els) => els.map((el) => [el.getAttribute('data-testid'), (el as HTMLElement).style.transform, (el as HTMLElement).offsetHeight].join(' ')))
      const before = await places()
      expect(before.length).toBeGreaterThan(8)
      await page.getByRole('button', { name: 'Anpassen' }).click()
      await expect(page.getByRole('region', { name: 'Startseite anpassen' })).toBeVisible()
      await page.waitForTimeout(500)
      expect(await places()).toEqual(before)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('an app is dragged onto the desktop, stays there, and goes back into a group', async ({ page }) => {
      await login(page)
      const app = page.locator('[data-app="ct:jellyfin"]')
      const group = page.getByTestId('tile-group').filter({ has: page.getByRole('heading', { name: 'Media & Downloads' }) })
      const single = page.getByTestId('single-app').filter({ has: app })
      const dragTo = async (x: number, y: number) => {
        await page.waitForTimeout(500) // blocks in place, and the click guard after the last drag is over
        const a = (await app.boundingBox())!
        await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
        await page.mouse.down()
        await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 12, { steps: 4 })
        await page.mouse.move(x, y, { steps: 20 })
      }
      await page.getByRole('button', { name: 'Anpassen' }).click()
      await dragTo(520, 490) // above the bar for customizing
      await page.mouse.up()
      // the message shows above the bar, not on it
      const note = (await page.getByRole('status').filter({ hasText: 'Jellyfin liegt jetzt einzeln' }).boundingBox())!
      expect(note.y + note.height).toBeLessThanOrEqual((await page.getByRole('region', { name: 'Startseite anpassen' }).boundingBox())!.y)
      await expect(single).toBeVisible()
      await expect(group.locator('[data-app="ct:jellyfin"]')).toHaveCount(0)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
      await page.reload()
      await hydrated(page)
      await expect(single.getByRole('link')).toHaveAttribute('href', 'https://jellyfin.home.example')
      // its dialog neither shows nor loses the invisible group
      await app.click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Bearbeiten …' }).click()
      const dialog = page.getByRole('dialog', { name: 'Jellyfin bearbeiten' })
      await expect(dialog.getByLabel('Gruppe', { exact: true })).toHaveValue('')
      await dialog.getByLabel('Name').fill('Kino')
      await dialog.getByRole('button', { name: 'Speichern' }).click()
      await expect(single).toContainText('Kino')

      await page.getByRole('button', { name: 'Anpassen' }).click()
      const g = (await group.boundingBox())!
      await dragTo(g.x + g.width / 2, g.y + g.height / 2)
      await expect(group).toHaveClass(/droptarget/)
      await page.mouse.up()
      await expect(group.locator('[data-app="ct:jellyfin"]')).toBeVisible()
      await expect(page.getByTestId('single-app')).toHaveCount(0)
      await page.waitForTimeout(500)
      await page.getByRole('button', { name: 'Kino bearbeiten' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Auf automatisch zurücksetzen' }).click()
      await expect(group).toContainText('Jellyfin')
      await resetLayout(page)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('right click: a group becomes a folder and back, gets another name, is hidden and comes back', async ({ page }) => {
      await login(page)
      const heading = (name: string) => page.getByTestId('tile-group').getByRole('heading', { name, exact: true })
      const pick = (name: string) =>
        page
          .getByRole('menuitem', { name, exact: true })
          .or(page.getByRole('menuitemcheckbox', { name, exact: true }))
          .click()
      await heading('System').click({ button: 'right' })
      await pick('Als Ordner anzeigen')
      const folder = page.getByRole('button', { name: 'Ordner System, 1 Apps' })
      await expect(folder).toBeVisible()
      await page.reload()
      await hydrated(page)
      await folder.click()
      const open = page.getByRole('dialog', { name: 'System' })
      await expect(open.getByRole('link', { name: /Vaultwarden/ })).toBeVisible()
      // a menu works inside the open folder, Escape closes only the menu
      await open.getByRole('link', { name: /Vaultwarden/ }).click({ button: 'right' })
      await expect(page.getByRole('menuitem', { name: 'Bearbeiten …' })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toHaveCount(0)
      await expect(open).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(open).toBeHidden()
      await folder.click({ button: 'right' })
      await pick('Als Ordner anzeigen')

      const place = async (name: string) => (await page.getByTestId(`grid-item-group:${name}`).boundingBox())!.x
      const x = await place('System')
      await heading('System').click({ button: 'right' })
      await pick('Umbenennen …')
      await page.getByRole('dialog', { name: 'Gruppe umbenennen' }).getByLabel('Name').fill('Küche & Co')
      await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click()
      await expect(heading('Küche & Co')).toBeVisible()
      await expect.poll(() => place('Küche & Co')).toBeCloseTo(x, 0)

      await heading('Küche & Co').click({ button: 'right' })
      await pick('Ausblenden')
      await expect(heading('Küche & Co')).toHaveCount(0)
      await page.getByRole('heading', { name: 'Smart Home' }).click({ button: 'right' })
      await page.keyboard.press('Escape')
      // the desktop itself has a menu too
      await page.mouse.click(520, 480, { button: 'right' })
      await pick('Widget hinzufügen')
      await page.getByRole('dialog', { name: 'Widget hinzufügen' }).getByRole('button', { name: 'Apps hinzufügen' }).click()
      await expect(heading('Küche & Co')).toBeVisible()

      await heading('Küche & Co').click({ button: 'right' })
      await pick('Gruppe auflösen')
      await expect(page.getByTestId('single-app').filter({ hasText: 'Vaultwarden' })).toBeVisible()
      await page.getByTestId('service-tile').filter({ hasText: 'Vaultwarden' }).click({ button: 'right' })
      await pick('Bearbeiten …')
      await page.getByRole('dialog').getByRole('button', { name: 'Auf automatisch zurücksetzen' }).click()
      await expect(heading('System')).toBeVisible()
      await page.getByRole('button', { name: 'Anpassen' }).click()
      await resetLayout(page)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('a widget is dragged out of the gallery to where it should go', async ({ page }) => {
      await login(page)
      await page.getByRole('button', { name: 'Anpassen' }).click()
      await page.getByRole('button', { name: 'Widget hinzufügen' }).click()
      const gallery = page.getByRole('dialog', { name: 'Widget hinzufügen' })
      const entry = gallery.getByTestId('catalog-entry').filter({ has: page.getByText('Speedtest', { exact: true }) })
      await entry.dragTo(page.locator('.desktop'), { targetPosition: { x: 60, y: 450 } })
      const widget = page.getByTestId('speed-widget')
      await expect(widget).toBeVisible()
      await expect.poll(async () => (await widget.boundingBox())!.x).toBeLessThan(100) // on the left, under the apps; a click would put it below the right column
      await expect(gallery).toBeVisible() // ready for the next one
      await page.keyboard.press('Escape')
      await expect(gallery).toBeHidden()
      await page.getByRole('button', { name: 'Speedtest entfernen' }).click()
      await expect(widget).toHaveCount(0)
      await resetLayout(page)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('phone: four apps side by side, a long press opens the menu and not the app', async ({ browser, baseURL }) => {
      const context = await browser.newContext({ baseURL, locale: 'de-DE', viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true })
      const page = await context.newPage()
      await login(page)
      const tiles = page.getByTestId('tile-group').first().getByTestId('service-tile')
      await expect.poll(async () => new Set((await Promise.all([0, 1, 2, 3].map((n) => tiles.nth(n).boundingBox()))).map((b) => Math.round(b!.y))).size).toBe(1)
      const b = (await tiles.first().boundingBox())!
      const touch = await context.newCDPSession(page)
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + 30 }] })
      await expect(page.getByRole('menuitem', { name: 'Bearbeiten …' })).toBeVisible()
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await page.waitForTimeout(300)
      await expect(page.getByRole('menu')).toBeVisible() // lifting the finger neither closes it nor opens the app
      expect(context.pages()).toHaveLength(1)
      await context.close()
    })

    test('a layout of an older version: the groups start where the apps card was, the widgets stay', async ({ page }) => {
      await login(page)
      // stored the way the older version did: a real save of the page (it has the session's token) with that content
      const old = {
        scope: 'page',
        breakpoint: 'lg',
        items: [
          { i: 'services', x: 4, y: 0, w: 8, h: 0 },
          { i: 'cpu', x: 0, y: 0, w: 4, h: 5 },
        ],
      }
      await page.route('**/api/layout', (r) => r.continue({ postData: JSON.stringify(old) }), { times: 1 })
      await page.getByRole('button', { name: 'Anpassen' }).click()
      await openView(page)
      const saved = page.waitForResponse('**/api/layout')
      await page.getByRole('radio', { name: 'Groß' }).click()
      expect((await saved).status()).toBe(200)
      await page.reload()
      await hydrated(page)
      const cpu = (await page.getByTestId('grid-item-cpu').boundingBox())!
      const media = (await page.getByTestId('grid-item-group:Media & Downloads').boundingBox())!
      expect(cpu.x).toBeLessThan(60)
      expect(media.x).toBeGreaterThan(cpu.x + cpu.width)
      expect(Math.abs(media.y - cpu.y)).toBeLessThan(2)
      await page.getByRole('button', { name: 'Anpassen' }).click()
      await resetLayout(page)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('a newly picked icon shows right away, even after the old one failed to load', async ({ page }) => {
      // Only "plex" exists; every other icon (the automatic one included) fails and falls back to a glyph.
      await page.route('**/api/icons/*', (r) =>
        r.request().url().endsWith('/api/icons/plex')
          ? r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#e5a00d"/></svg>' })
          : r.fulfill({ status: 404, body: 'not found' }),
      )
      await page.route('**/api/favicon/*', (r) => r.fulfill({ status: 404, body: 'not found' }))
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      const icon = page.getByTestId('service-tile').filter({ hasText: 'Jellyfin' }).locator('[data-size]')
      await expect(icon.locator('svg')).toBeVisible() // the fallback glyph
      await page.getByRole('button', { name: 'Anpassen' }).click()
      await page.getByRole('button', { name: 'Jellyfin bearbeiten' }).click()
      let dialog = page.getByRole('dialog', { name: 'Jellyfin bearbeiten' })
      await dialog.getByLabel('Icon suchen').fill('plex')
      await dialog.getByRole('button', { name: 'Speichern' }).click()
      await expect(dialog).toBeHidden()
      await expect(icon).toHaveAttribute('data-icon', 'plex')
      await expect(icon.locator('img')).toHaveAttribute('src', '/api/icons/plex') // without a reload
      await expect.poll(() => icon.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)

      // Opened again, the dialog shows this icon (not the one of the service edited before)
      await page.getByRole('button', { name: 'Jellyfin bearbeiten' }).click()
      dialog = page.getByRole('dialog', { name: 'Jellyfin bearbeiten' })
      await expect(dialog.getByLabel('Icon suchen')).toHaveValue('plex')
      await dialog.getByRole('button', { name: 'Auf automatisch zurücksetzen' }).click()
      await expect(icon).not.toHaveAttribute('data-icon', 'plex')
      await expect(icon.locator('svg')).toBeVisible()
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('app tiles: wide screens get more columns instead of wider tiles; gaps close in edit mode and stay closed', async ({ page }) => {
      await page.setViewportSize({ width: 2400, height: 1400 })
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      const jellyfin = page.getByTestId('grid-item-ct:jellyfin')
      // 10 columns made a tile about 200 px wide here; now the card gets more columns
      await expect.poll(async () => (await jellyfin.boundingBox())!.width).toBeLessThan(150)

      const group = page.getByTestId('tile-group').filter({ has: jellyfin })
      const grid = group.locator('.react-grid-layout')
      /** Whether the group's tiles sit one after the other from the top left, without holes. */
      const packed = async () => {
        const g = (await grid.boundingBox())!
        const boxes = await Promise.all((await grid.locator('[data-testid^="grid-item-"]').all()).map((el) => el.boundingBox()))
        const step = boxes[0]!.width + 8
        const rowStep = boxes[0]!.height + 8
        const cols = Math.round((g.width + 8) / step)
        const cells = boxes.map((b) => Math.round((b!.y - g.y) / rowStep) * cols + Math.round((b!.x - g.x) / step)).sort((a, b) => a - b)
        return cells.every((c, n) => c === n)
      }
      await expect.poll(packed).toBe(true)

      await page.getByRole('button', { name: 'Anpassen' }).click()
      // A wider group has room at the right end of the row
      await jellyfin.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(300)
      const block = page.locator('.grid-item.pane').filter({ has: jellyfin })
      const edge = (await block.locator(':scope > .react-resizable-handle-e').boundingBox())!
      const width = (await grid.boundingBox())!.width
      await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2)
      await page.mouse.down()
      await page.mouse.move(edge.x + edge.width / 2 + 280, edge.y + edge.height / 2, { steps: 12 })
      await page.mouse.up()
      await expect.poll(async () => (await grid.boundingBox())!.width).toBeGreaterThan(width + 200)
      await page.waitForTimeout(500) // in place
      // Drag Jellyfin there: a hole stays where it was
      const a = (await jellyfin.boundingBox())!
      const g = (await grid.boundingBox())!
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
      await page.mouse.down()
      await page.mouse.move(g.x + g.width - a.width / 2, a.y + a.height / 2, { steps: 20 })
      await page.mouse.up()
      await expect.poll(packed).toBe(false)

      await openView(page)
      await page.getByRole('button', { name: 'Lücken schließen' }).click()
      await expect.poll(packed).toBe(true)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
      await page.reload()
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      await expect.poll(packed).toBe(true)

      await page.getByRole('button', { name: 'Anpassen' }).click()
      await resetLayout(page)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('icon size of the service tiles: one setting for all, only in edit mode, kept across reloads, reset to medium', async ({ page }) => {
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      const sizes = page.getByRole('radiogroup', { name: 'Icon-Größe' })
      await expect(sizes).toHaveCount(0) // not outside edit mode
      const icons = page.getByTestId('service-tile').locator('[data-size]')
      const box = async () => (await page.getByTestId('service-tile').filter({ hasText: 'Jellyfin' }).locator('[data-size]').boundingBox())!.width
      const medium = await box()

      await page.getByRole('button', { name: 'Anpassen' }).click()
      await openView(page)
      await expect(sizes.getByRole('radio', { name: 'Mittel' })).toHaveAttribute('aria-checked', 'true')
      await sizes.getByRole('radio', { name: 'Groß' }).click()
      await expect(sizes.getByRole('radio', { name: 'Groß' })).toHaveAttribute('aria-checked', 'true')
      await expect.poll(box).toBeGreaterThan(medium)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()

      await page.reload()
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      for (const el of await icons.all()) await expect(el).toHaveAttribute('data-size', 'lg') // every tile, not just one
      // the tile keeps room for the name under the larger icon
      const tile = page.getByTestId('service-tile').filter({ hasText: 'Jellyfin' })
      const name = (await tile.getByText('Jellyfin', { exact: true }).boundingBox())!
      const frame = (await tile.boundingBox())!
      expect(name.y + name.height).toBeLessThanOrEqual(frame.y + frame.height)

      await page.getByRole('button', { name: 'Anpassen' }).click()
      await openView(page)
      await sizes.getByRole('radio', { name: 'Klein' }).click()
      await expect.poll(box).toBeLessThan(medium)
      await resetLayout(page)
      await expect(sizes.getByRole('radio', { name: 'Mittel' })).toHaveAttribute('aria-checked', 'true')
      await expect.poll(box).toBeCloseTo(medium, 0)
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('motion: no setting of its own; the system\'s "reduce motion" stops it, spinners keep turning', async ({ browser, page }) => {
      await login(page)
      await expect(page.getByRole('radiogroup', { name: 'Animationen' })).toHaveCount(0)
      await page.keyboard.press('Control+k')
      await page.getByRole('combobox', { name: 'Suchen' }).fill('animationen')
      await expect(page.getByRole('listbox').getByRole('option', { name: /Animationen:/ })).toHaveCount(0)
      await page.keyboard.press('Escape')
      // normally the page fades in
      expect(
        await page
          .locator('main > *')
          .first()
          .evaluate((el) => getComputedStyle(el).animationName),
      ).toBe('page-in')

      const ctx = await browser.newContext({ reducedMotion: 'reduce' })
      const still = await ctx.newPage()
      await login(still)
      expect(
        await still
          .locator('main > *')
          .first()
          .evaluate((el) => getComputedStyle(el).animationName),
      ).toBe('none')
      // a spinner says that something is happening: it keeps turning
      await still.evaluate(() => {
        const sp = document.createElement('span')
        sp.className = 'spinner'
        sp.id = 'probe'
        document.body.append(sp)
      })
      expect(await still.locator('#probe').evaluate((el) => getComputedStyle(el).animationName)).toBe('spin')
      await ctx.close()
    })

    test('color themes: swatches in the settings and the palette; the whole UI follows; kept per browser', async ({ page }) => {
      await login(page)
      await page.goto('/settings')
      const html = page.locator('html')
      const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim())
      const pageBg = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)
      await expect(html).toHaveAttribute('data-theme', 'quadeck') // default
      expect(await accent()).toBe('#7cc4b8')
      const before = await pageBg()
      const group = page.getByRole('radiogroup', { name: 'Farbschema' })
      await expect(group.getByRole('radio', { name: 'Quadeck' })).toHaveAttribute('aria-checked', 'true')
      await hydrated(page)
      await group.getByRole('radio', { name: 'Amethyst' }).click()
      await expect(html).toHaveAttribute('data-theme', 'amethyst')
      expect(await accent()).toBe('#b4a0ff')
      expect(await pageBg()).not.toBe(before) // the surfaces change too, not only the accent
      // the mark of the open app in the dock uses the new accent
      const mark = () => page.evaluate(() => getComputedStyle(document.querySelector('.dock-app[aria-current=page]')!, '::after').backgroundColor)
      expect(await mark()).toBe('rgb(180, 160, 255)')
      await page.reload()
      await expect(html).toHaveAttribute('data-theme', 'amethyst') // set before the first paint
      // hydrated (the server renders the default swatch as checked): only now Ctrl+K has a listener
      await expect(page.getByRole('radiogroup', { name: 'Farbschema' }).getByRole('radio', { name: 'Amethyst' })).toHaveAttribute('aria-checked', 'true')
      // from the command palette
      await page.keyboard.press('Control+k')
      await page.getByRole('combobox', { name: 'Suchen' }).fill('farbschema kupfer')
      await page.keyboard.press('Enter')
      await expect(html).toHaveAttribute('data-theme', 'copper')
      expect(await accent()).toBe('#e39b6f')
      await page.getByRole('radiogroup', { name: 'Farbschema' }).getByRole('radio', { name: 'Quadeck' }).click()
      await expect(html).toHaveAttribute('data-theme', 'quadeck')
      expect(await pageBg()).toBe(before)
    })

    test('command palette: Ctrl+K, search, navigate and unit actions', async ({ page }) => {
      await login(page)
      await page.getByRole('img', { name: 'live verbunden' }).waitFor()
      await page.keyboard.press('Control+k')
      const input = page.getByRole('combobox', { name: 'Suchen' })
      await input.fill('qbit')
      await expect(page.getByRole('listbox').getByRole('option').first()).toContainText('qBittorrent')
      await input.fill('fehlgeschlagene')
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(/\/units\?filter=failed/)
      // Unit action from the palette goes through the usual confirmation
      await page.getByRole('button', { name: /Suchen/ }).click()
      await page.getByRole('combobox', { name: 'Suchen' }).fill('caddy neu')
      await page.keyboard.press('Enter')
      await unlock(page)
      await expect(page.getByRole('dialog')).toContainText('systemctl restart caddy.service')
      await page.getByRole('dialog').getByRole('button', { name: 'Abbrechen' }).click()
      // "Edit the overview" opens the edit mode
      await page.getByRole('button', { name: /Suchen/ }).click()
      await page.getByRole('combobox', { name: 'Suchen' }).fill('widgets')
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL('/')
      await expect(page.getByRole('banner').getByRole('button', { name: 'Fertig' })).toBeVisible()
      await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
    })

    test('services: filters, one page per service, its log', async ({ page }) => {
      await login(page)
      await page.getByRole('navigation', { name: 'Dock' }).getByRole('link', { name: 'Dienste' }).click()
      await expect(page.getByTestId('unit-row')).toHaveCount(17) // all: timers and sockets that start a listed service are part of its row
      await page
        .getByRole('group', { name: 'Filter' })
        .getByRole('link', { name: /^Container/ })
        .click()
      await expect(page.getByTestId('unit-row')).toHaveCount(9) // containers and the units their Quadlet files make
      await page.getByRole('link', { name: /Nur Probleme/ }).click()
      await expect(page).toHaveURL(/filter=failed/)
      await expect(page.getByTestId('unit-row')).toHaveCount(1) // immich-ml was restarted above
      const row = page.getByTestId('unit-row')
      await expect(row).toContainText('Prozess endete mit Exit 1')
      await expect(row).toContainText('So 04:00') // started by its timer

      await row.getByRole('link', { name: 'backup-offsite' }).click() // the name opens the service's page
      await expect(page).toHaveURL('/units/backup-offsite')
      await expect(page.getByRole('heading', { level: 1 })).toContainText('backup-offsite')
      await expect(page.getByRole('alert')).toContainText('Prozess endete mit Exit 1')
      await page.getByRole('navigation', { name: 'Bereiche des Dienstes' }).getByRole('link', { name: 'Protokoll' }).click()
      await expect(page).toHaveURL('/units/backup-offsite?tab=log')
      await expect(page.getByTestId('journal')).toBeVisible()
      // the whole journal stays on the Journal page
      await page.goto('/journal')
      await hydrated(page)
      await page.getByRole('button', { name: 'Alle Dienste' }).click()
      await expect(page.getByTestId('journal')).toContainText("Failed with result 'oom-kill'")
      await page.getByRole('button', { name: 'Fehler' }).click()
      await expect(page.getByTestId('journal')).not.toContainText('Playback started')
    })

    test('installable as an app: manifest, icons and the iOS tags, readable before the login', async ({ page, request }) => {
      const manifest = await request.get('/manifest.webmanifest')
      expect(manifest.ok()).toBe(true)
      expect(manifest.headers()['content-type']).toContain('application/manifest+json')
      const m = (await manifest.json()) as { name: string; start_url: string; display: string; icons: { src: string; sizes: string; purpose?: string }[] }
      expect(m).toMatchObject({ name: 'Quadeck', start_url: '/', display: 'standalone' })
      expect(m.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
      expect(m.icons.some((i) => i.purpose === 'maskable')).toBe(true)
      for (const icon of [...m.icons.map((i) => i.src), '/icons/apple-touch-icon.png']) {
        const r = await request.get(icon)
        expect(r.ok(), icon).toBe(true)
      }

      await page.goto('/login') // the login page already offers the install, before anyone signs in
      await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
      await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/icons/apple-touch-icon.png')
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0b0f14')
      // Chrome's own verdict; Playwright's contexts are always incognito, nothing else may be missing
      const cdp = await page.context().newCDPSession(page)
      const { installabilityErrors } = (await cdp.send('Page.getInstallabilityErrors')) as { installabilityErrors: { errorId: string }[] }
      expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito')).toEqual([])
    })

    test('API refuses anonymous and cross-site requests', async ({ request, page }) => {
      expect((await request.get('/api/events')).status()).toBe(401)
      expect((await request.post('/api/units', { data: { name: 'jellyfin.service', action: 'stop' } })).status()).toBe(401)
      await login(page)
      const res = await page.request.post('/api/units', { data: { name: 'jellyfin.service', action: 'stop' }, headers: { origin: 'http://evil.example' } })
      expect(res.status()).toBe(403)
      const noCsrf = await page.request.post('/api/units', { data: { name: 'jellyfin.service', action: 'stop' }, headers: { 'accept-language': 'de-DE' } })
      expect(noCsrf.status()).toBe(403)
      expect(await noCsrf.json()).toEqual({ error: 'CSRF-Token fehlt oder ist ungültig' })
    })
  })

test('tablet: the search in the top bar stays on one line next to the edit button', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await login(page)
  const search = page.getByRole('banner').getByRole('button', { name: 'Suchen' })
  await expect(page.getByRole('banner').getByRole('button', { name: 'Anpassen' })).toBeVisible()
  const outside = await search.evaluate((el) => Math.max(...[...el.children].map((c) => c.getBoundingClientRect().height)) - el.clientHeight)
  expect(outside, 'the text is taller than the button').toBeLessThanOrEqual(0)
})
