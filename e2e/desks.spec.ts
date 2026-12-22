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
    await customize(page)
    await desk(page, 'Zwei').tap()
    await page.getByRole('dialog', { name: 'Desktop umbenennen' }).getByRole('button', { name: 'Desktop löschen' }).tap()
    await expect(desk(page, 'Zwei')).toHaveCount(0)
  })
})
