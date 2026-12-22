import { type BrowserContext, expect, type Page, test } from '@playwright/test'

// Runs after dashboard.spec.ts (password set there). The start page as a desktop: menus, gallery, touch.
const PASSWORD = 'e2e-password-123'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
}

type Point = { x: number; y: number }

/** A finger on the screen, as the browser gets it (scrolling included). */
async function finger(context: BrowserContext, page: Page) {
  const cdp = await context.newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Point[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  return {
    down: (at: Point) => send('touchStart', [at]),
    move: async (from: Point, to: Point) => {
      for (let n = 1; n <= 10; n++) await send('touchMove', [{ x: from.x + ((to.x - from.x) * n) / 10, y: from.y + ((to.y - from.y) * n) / 10 }])
    },
    up: () => send('touchEnd', []),
  }
}

test('a menu opened near the bottom of the screen shows all of its items', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page)
  await page.mouse.click(4, 880, { button: 'right' })
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  const box = (await menu.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(900)
})

test('a widget dragged out of the gallery and let go over the gallery is not added', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: 'Anpassen' }).click()
  await page.getByRole('button', { name: 'Widget hinzufügen' }).click()
  const gallery = page.getByRole('dialog', { name: 'Widget hinzufügen' })
  const entry = gallery.getByTestId('catalog-entry').filter({ has: page.getByText('Speedtest', { exact: true }) })
  await entry.dragTo(gallery.getByRole('searchbox'))
  await page.waitForTimeout(500) // time for a wrong one to show up
  await expect(page.getByTestId('speed-widget')).toHaveCount(0)
})

test('two single apps become a group where they were; a group under the name of a hidden one shows', async ({ page }) => {
  await login(page)
  const app = (key: string) => page.locator(`[data-app="${key}"]`)
  const pick = (name: string) => page.getByRole('menuitem', { name, exact: true }).click()
  const drag = async (key: string, to: Point) => {
    await page.waitForTimeout(500) // blocks in place
    const b = (await app(key).boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + 12, b.y + b.height / 2 + 12, { steps: 4 })
    await page.mouse.move(to.x, to.y, { steps: 20 })
    await page.mouse.up()
  }
  await page.getByRole('button', { name: 'Anpassen' }).click()
  await drag('ct:jellyfin', { x: 700, y: 480 })
  await expect(page.getByTestId('single-app').filter({ has: app('ct:jellyfin') })).toBeVisible()
  await app('ct:immich-server').click({ button: 'right' })
  await pick('Einzeln auf die Startseite')
  await expect(page.getByTestId('single-app')).toHaveCount(2)
  await page.waitForTimeout(500)
  const at = (await app('ct:jellyfin').boundingBox())!
  await drag('ct:immich-server', { x: at.x + at.width / 2, y: at.y + at.height / 2 })
  const naming = page.getByRole('dialog', { name: 'Neue Gruppe' })
  await naming.getByLabel('Name').fill('Kino')
  await naming.getByRole('button', { name: 'Speichern' }).click()
  await expect.poll(async () => Math.abs(((await page.getByTestId('grid-item-group:Kino').boundingBox())?.x ?? 0) - at.x)).toBeLessThan(5)

  await page.getByRole('heading', { name: 'System' }).click({ button: 'right' })
  await pick('Ausblenden')
  await expect(page.getByTestId('grid-item-group:System')).toHaveCount(0)
  await app('ct:jellyfin').click({ button: 'right' })
  await pick('Neue Gruppe …')
  await naming.getByLabel('Name').fill('System')
  await naming.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByTestId('grid-item-group:System').locator('[data-app="ct:jellyfin"]')).toBeVisible()

  for (const [key, name] of [
    ['ct:jellyfin', 'Jellyfin'],
    ['ct:immich-server', 'Immich'],
  ] as const) {
    await app(key).click({ button: 'right' })
    await pick('Bearbeiten …')
    await page
      .getByRole('dialog', { name: `${name} bearbeiten` })
      .getByRole('button', { name: 'Auf automatisch zurücksetzen' })
      .click()
    await expect(page.getByTestId('grid-item-group:Media & Downloads').locator(`[data-app="${key}"]`)).toBeVisible()
  }
  await page.getByRole('button', { name: 'Ansicht', exact: true }).click()
  await page.getByRole('button', { name: 'Auf Auto-Layout zurücksetzen' }).click()
  await expect(page.getByText('Auto-Layout wiederhergestellt')).toBeVisible()
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('customizing: the page still scrolls with a finger on a widget, its grip moves it', async ({ page, context }) => {
    await login(page)
    await page.getByRole('button', { name: 'Anpassen' }).click()
    const card = page.getByTestId('grid-item-cpu')
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(400)
    const before = await page.evaluate(() => scrollY)
    let saves = 0
    page.on('request', (r) => {
      if (r.url().endsWith('/api/layout')) saves++
    })
    const touch = await finger(context, page)
    let b = (await card.boundingBox())!
    const from = { x: b.x + b.width / 2, y: b.y + b.height / 2 + 20 }
    await touch.down(from)
    await touch.move(from, { x: from.x, y: from.y - 150 })
    await touch.up()
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 50)
    await page.waitForTimeout(1000) // gliding over
    expect(saves).toBe(0) // it only scrolled, the widget was not dragged along
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' })) // the glide may have taken it off the screen
    await page.waitForTimeout(300)
    const grip = (await page.getByRole('button', { name: 'CPU verschieben' }).boundingBox())!
    b = (await card.boundingBox())!
    const g = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 }
    await touch.down(g)
    await touch.move(g, { x: g.x + 80, y: g.y + 10 })
    await expect.poll(async () => (await card.boundingBox())!.x - b.x).toBeGreaterThan(60)
    await touch.move({ x: g.x + 80, y: g.y + 10 }, g)
    await touch.up()
  })

  test('a menu opened near the bottom of the screen shows all of its items', async ({ page, context }) => {
    await login(page)
    const touch = await finger(context, page)
    await touch.down({ x: 6, y: 700 })
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await touch.up()
    const box = (await menu.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(844)
  })

  test('the finger slips after a long press: the first tap in the menu still counts', async ({ page, context }) => {
    await login(page)
    const touch = await finger(context, page)
    await touch.down({ x: 6, y: 500 })
    await expect(page.getByRole('menu')).toBeVisible()
    await page.waitForTimeout(300)
    await touch.move({ x: 6, y: 500 }, { x: 6, y: 300 })
    await touch.up()
    await page.waitForTimeout(1500) // the page glides to a stop; until then the browser itself takes a tap as "stop"
    await expect(page.getByRole('menu')).toBeVisible()
    await page.getByRole('menuitem', { name: 'Widget hinzufügen' }).tap({ timeout: 3000 })
    await expect(page.getByRole('dialog', { name: 'Widget hinzufügen' })).toBeVisible()
  })

  test("Quadeck's own apps: hold for the menu, move while customizing, the place is kept", async ({ page, context }) => {
    await login(page)
    const touch = await finger(context, page)
    const terminal = page.getByTestId('grid-item-app:terminal')
    const middle = async () => {
      const b = (await terminal.boundingBox())!
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    }
    await terminal.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(400)
    await touch.down(await middle())
    await expect(page.getByRole('menuitem', { name: 'Öffnen' })).toBeVisible()
    await touch.up()
    await page.getByRole('menuitem', { name: 'Anpassen' }).click()
    await expect(page.getByRole('banner').getByRole('button', { name: 'Fertig' })).toBeVisible()
    await page.waitForTimeout(400)
    const from = await middle()
    const saved = page.waitForResponse('**/api/layout')
    await touch.down(from)
    await touch.move(from, { x: 60, y: from.y + 5 })
    await touch.up()
    expect((await saved).status()).toBe(200)
    await expect(page).toHaveURL('/') // moved, not opened
    await page.reload()
    await expect.poll(async () => (await middle()).x).toBeLessThan(120)
    for (const id of ['system', 'network', 'settings']) await expect(page.getByTestId(`grid-item-app:${id}`)).toBeVisible()
  })

  test('customizing: a tap on the name of a group renames it', async ({ page }) => {
    await login(page)
    await page.getByRole('button', { name: 'Anpassen' }).tap()
    await page.waitForTimeout(500)
    await page.getByRole('button', { name: /^System: ziehen/ }).tap()
    await expect(page.getByRole('dialog', { name: 'Gruppe umbenennen' })).toBeVisible({ timeout: 2000 })
  })

  test('customizing: a tap on an app edits it', async ({ page }) => {
    await login(page)
    await page.getByRole('button', { name: 'Anpassen' }).tap()
    await page.waitForTimeout(500)
    await page.getByRole('button', { name: 'Vaultwarden bearbeiten' }).tap()
    await expect(page.getByRole('dialog', { name: 'Vaultwarden bearbeiten' })).toBeVisible({ timeout: 2000 })
  })
})
