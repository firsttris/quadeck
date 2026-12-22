import { expect, type Page, test } from '@playwright/test'

// Runs after dashboard.spec.ts (password set there). Several desktops on the start page.
const PASSWORD = 'e2e-password-123'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
}
const bar = (page: Page) => page.getByRole('navigation', { name: 'Desktops' })
const desk = (page: Page, name: string) => bar(page).getByRole('button', { name, exact: true })
const customize = (page: Page) => page.getByRole('banner').getByRole('button', { name: 'Anpassen' }).click()

/** Calls to the API for what a test prepares and tidies up; the token is in what the page was rendered with. */
async function client(page: Page) {
  const token = /csrf:"([^"]+)"/.exec(await (await page.request.get('/')).text())![1]!
  return async (method: string, path: string, data?: unknown) => {
    const res = await page.request.fetch(path, { method, data, headers: { 'x-csrf-token': token } })
    expect(res.ok(), `${method} ${path}`).toBe(true)
    return res.json()
  }
}
type Client = Awaited<ReturnType<typeof client>>

/** What a test has made is gone after it, also when it fails. */
const undo: (() => Promise<unknown>)[] = []
test.afterEach(async () => {
  for (const fn of undo.splice(0)) await fn()
})
async function addDesk(api: Client, name: string): Promise<string> {
  const { id } = await api('POST', '/api/layout/desks', { name })
  undo.push(() => api('DELETE', `/api/layout/desks?id=${id}`))
  return id
}
const removeLink = (api: Client, id: number) => undo.push(() => api('DELETE', `/api/links/${id}`))
async function addLink(api: Client, name: string, group: string) {
  const { link } = await api('POST', '/api/links', { name, group, url: 'http://192.168.1.9', healthCheck: false })
  removeLink(api, link.id)
}

async function dragTo(page: Page, from: { x: number; y: number }, name: string) {
  const b = (await desk(page, name).boundingBox())!
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 12, from.y + 12, { steps: 4 })
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 20 })
  await expect(desk(page, name)).toHaveClass(/droptarget/)
  await page.mouse.up()
  await page.waitForTimeout(500)
}

test('a second desktop: made, filled by dragging and by menu, open again after a reload, deleted', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await login(page)
  await expect(bar(page)).toHaveCount(0) // one desktop: nothing to choose
  await customize(page)
  await bar(page).getByRole('button', { name: 'Neuer Desktop' }).click()
  await page.getByRole('dialog', { name: 'Neuer Desktop' }).getByLabel('Name').fill('Medien')
  await page.getByRole('dialog', { name: 'Neuer Desktop' }).getByRole('button', { name: 'Speichern' }).click()
  await expect(desk(page, 'Medien')).toHaveAttribute('aria-current', 'true')
  await expect(page.getByText('Dieser Desktop ist noch leer')).toBeVisible()
  await expect(page.getByTestId('grid-item-cpu')).toHaveCount(0)

  // a new widget lands on the desktop that is open
  await page.getByRole('button', { name: 'Widget hinzufügen' }).first().click()
  const gallery = page.getByRole('dialog', { name: 'Widget hinzufügen' })
  await gallery.getByRole('button', { name: 'Speedtest hinzufügen' }).click()
  await expect(page.getByTestId('speed-widget')).toBeVisible()
  await desk(page, 'Start').click()
  await expect(page.getByTestId('grid-item-cpu')).toBeVisible()
  await expect(page.getByTestId('speed-widget')).toHaveCount(0)

  // a widget and an app out of its group are dropped on the name
  await page.waitForTimeout(500)
  const cpu = (await page.getByTestId('grid-item-cpu').boundingBox())!
  await dragTo(page, { x: cpu.x + 60, y: cpu.y + 80 }, 'Medien')
  await expect(page.getByTestId('grid-item-cpu')).toHaveCount(0)
  const jellyfin = page.locator('[data-app="ct:jellyfin"]')
  const j = (await jellyfin.boundingBox())!
  await dragTo(page, { x: j.x + j.width / 2, y: j.y + 40 }, 'Medien')
  await expect(jellyfin).toHaveCount(0)
  // a group goes there by its menu
  await page.getByRole('heading', { name: 'Smart Home' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Medien', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Smart Home' })).toHaveCount(0)

  await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
  await page.keyboard.press('ArrowRight')
  const all = async () => {
    for (const el of [page.getByTestId('grid-item-cpu'), jellyfin, page.getByRole('heading', { name: 'Smart Home' }), page.getByTestId('speed-widget')]) await expect(el).toBeVisible()
    await expect(page.getByTestId('grid-item-ram')).toHaveCount(0)
  }
  await all()
  // the server renders the one that was open, and closing an app leads back to it
  const html = await (await page.request.get('/')).text()
  expect(html).toContain('Smart Home')
  expect(html).not.toContain('Media &amp; Downloads</span></h2>')
  await page.reload()
  await all()
  await page.getByRole('link', { name: 'Einstellungen' }).click()
  await page.getByRole('link', { name: /schließen/ }).click()
  await all()

  // another browser starts on the first one
  const other = await (await browser.newContext({ baseURL, locale: 'de-DE' })).newPage()
  await login(other)
  await expect(desk(other, 'Start')).toHaveAttribute('aria-current', 'true')
  await other.context().close()

  // a new name, then deleted: everything is back on the first
  await customize(page)
  await desk(page, 'Medien').click()
  const dialog = page.getByRole('dialog', { name: 'Desktop umbenennen' })
  await dialog.getByLabel('Name').fill('Filme')
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await desk(page, 'Filme').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Umbenennen …' }).click()
  await dialog.getByRole('button', { name: 'Desktop löschen' }).click()
  await expect(desk(page, 'Filme')).toHaveCount(0)
  for (const el of [page.getByTestId('grid-item-cpu'), page.getByTestId('grid-item-ram'), jellyfin, page.getByRole('heading', { name: 'Smart Home' })]) await expect(el).toBeVisible()

  await page.getByRole('button', { name: 'Speedtest entfernen' }).click()
  await jellyfin.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Bearbeiten …' }).click()
  await page.getByRole('dialog', { name: 'Jellyfin bearbeiten' }).getByRole('button', { name: 'Auf automatisch zurücksetzen' }).click()
  await page.getByRole('button', { name: 'Ansicht', exact: true }).click()
  await page.getByRole('button', { name: 'Auf Auto-Layout zurücksetzen' }).click()
  await expect(page.getByText('Auto-Layout wiederhergestellt')).toBeVisible()
})

test('a group that is renamed into one on another desktop leaves that one where it is', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await login(page)
  const api = await client(page)
  await addLink(api, 'Eins', 'Hier')
  await addLink(api, 'Zwei', 'Drüben')
  const other = await addDesk(api, 'Andere')
  await api('POST', '/api/layout/desks', { move: ['group:Drüben'], to: other })
  await page.reload()
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
  await expect(page.getByRole('heading', { name: 'Hier' })).toBeVisible()
  await desk(page, 'Andere').click()
  await page.getByRole('heading', { name: 'Drüben' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Umbenennen …' }).click()
  const dialog = page.getByRole('dialog', { name: 'Gruppe umbenennen' })
  await dialog.getByLabel('Name').fill('Hier')
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await expect(dialog).toBeHidden()
  await desk(page, 'Start').click()
  await expect(page.locator('[data-tile-group="Hier"]').getByTestId('service-tile')).toHaveCount(2)
  await page.reload()
  await expect(desk(page, 'Start')).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('heading', { name: 'Hier' })).toBeVisible()
})

test('an app in a new group, added or edited, lies on the desktop that is open', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await login(page)
  const api = await client(page)
  await addDesk(api, 'Andere')
  await page.reload()
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
  await desk(page, 'Andere').click()
  await customize(page)
  await page.getByRole('button', { name: 'Link hinzufügen' }).click()
  const add = page.getByRole('dialog', { name: 'Link hinzufügen' })
  await add.getByLabel('Name').fill('Drucker')
  await add.getByLabel('URL').fill('http://192.168.1.9')
  await add.getByLabel('Gruppe').fill('Geräte')
  const made = page.waitForResponse((r) => r.url().endsWith('/api/links'))
  await add.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
  removeLink(api, (await (await made).json()).link.id)
  await expect(page.getByRole('heading', { name: 'Geräte' })).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
  await page.getByRole('link', { name: /Drucker/ }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Bearbeiten …' }).click()
  const edit = page.getByRole('dialog', { name: 'Link „Drucker“ bearbeiten' })
  await edit.getByLabel('Gruppe').fill('Büro')
  await edit.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('heading', { name: 'Büro' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Büro' })).toBeVisible()
})

test('the message about a move does not cover the names of the desktops', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await login(page)
  const api = await client(page)
  await addDesk(api, 'Andere')
  await page.reload()
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
  await page.getByRole('heading', { name: 'Smart Home' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Andere', exact: true }).click()
  const note = (await page.getByRole('status').filter({ hasText: 'Liegt jetzt auf „Andere“' }).boundingBox())!
  const names = (await bar(page).boundingBox())!
  expect(note.y + note.height).toBeLessThanOrEqual(names.y)
})

test('an app on its own that is let go on the name of its own desktop is not moved', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await login(page)
  const api = await client(page)
  undo.push(() => api('DELETE', '/api/layout'))
  await addLink(api, 'Drucker', '~drucker')
  await addDesk(api, 'Andere')
  await page.reload()
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
  await customize(page)
  const moves: string[] = []
  page.on('request', (r) => r.url().endsWith('/api/services/override') && moves.push(r.postData() ?? ''))
  const app = page.getByTestId('single-app').filter({ hasText: 'Drucker' })
  await app.scrollIntoViewIfNeeded()
  await page.waitForTimeout(500)
  const a = (await app.locator('[data-size]').boundingBox())!
  await dragTo(page, { x: a.x + a.width / 2, y: a.y + a.height / 2 }, 'Start')
  expect(moves).toEqual([])
})

test('the start page comes to rest: no request stays open', async ({ page }) => {
  await login(page)
  const open = new Set<string>()
  page.on('request', (r) => open.add(r.url()))
  page.on('requestfinished', (r) => open.delete(r.url()))
  page.on('requestfailed', (r) => open.delete(r.url()))
  await page.reload()
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
  // only the live stream stays
  await expect.poll(() => [...open].map((u) => new URL(u).pathname).filter((p) => p !== '/api/events')).toEqual([])
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('a swipe across the page opens the next desktop, scrolling does not', async ({ page, context }) => {
    await login(page)
    await customize(page)
    await bar(page).getByRole('button', { name: 'Neuer Desktop' }).tap()
    await page.getByRole('dialog', { name: 'Neuer Desktop' }).getByLabel('Name').fill('Zwei')
    await page.getByRole('dialog', { name: 'Neuer Desktop' }).getByRole('button', { name: 'Speichern' }).tap()
    await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).tap()
    const cdp = await context.newCDPSession(page)
    const swipe = async (dx: number, dy: number) => {
      const at = { x: 195 - dx / 2, y: 420 - dy / 2 }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
      for (let n = 1; n <= 8; n++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x + (dx * n) / 8, y: at.y + (dy * n) / 8 }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    await swipe(200, 10)
    await expect(desk(page, 'Start')).toHaveAttribute('aria-current', 'true')
    await expect(page).toHaveURL('/') // no app was opened by it
    await swipe(-20, -200)
    await page.waitForTimeout(300)
    await expect(desk(page, 'Start')).toHaveAttribute('aria-current', 'true')
    await swipe(-200, 10)
    await expect(desk(page, 'Zwei')).toHaveAttribute('aria-current', 'true')
    await page.waitForTimeout(1000) // while a swipe glides on, the browser takes a tap as "stop", not as a click
    await customize(page)
    await desk(page, 'Zwei').tap()
    await page.getByRole('dialog', { name: 'Desktop umbenennen' }).getByRole('button', { name: 'Desktop löschen' }).tap()
    await expect(desk(page, 'Zwei')).toHaveCount(0)
  })

  test('zoomed in, a finger that moves the picture sideways stays on the desktop', async ({ page, context }) => {
    await login(page)
    const api = await client(page)
    await addDesk(api, 'Zwei')
    await page.reload()
    await page.getByRole('img', { name: 'live verbunden' }).waitFor()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 })
    await expect.poll(() => page.evaluate(() => visualViewport!.scale)).toBe(2)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 420 }] })
    for (let n = 1; n <= 8; n++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 300 - 25 * n, y: 420 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(300)
    await expect(desk(page, 'Start')).toHaveAttribute('aria-current', 'true')
  })

  test('with many desktops the name of the open one is on the screen', async ({ page }) => {
    await login(page)
    const api = await client(page)
    for (const name of ['Medien', 'Smart Home', 'Netzwerk', 'Überwachung', 'Werkstatt']) await addDesk(api, name)
    await page.reload()
    await page.getByRole('img', { name: 'live verbunden' }).waitFor()
    for (let n = 0; n < 5; n++) await page.keyboard.press('ArrowRight')
    await expect(desk(page, 'Werkstatt')).toHaveAttribute('aria-current', 'true')
    await expect(desk(page, 'Werkstatt')).toBeInViewport({ ratio: 1 })
    await page.reload()
    await expect(desk(page, 'Werkstatt')).toBeInViewport({ ratio: 1 })
  })
})
