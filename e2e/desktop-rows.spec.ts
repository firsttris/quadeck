import { expect, type Page, test } from '@playwright/test'

// Runs after dashboard.spec.ts (password set there). Icons of every kind on common lines, and the room of a group on phones.
const PASSWORD = 'e2e-password-123'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
}
async function api(page: Page, method: 'POST' | 'DELETE', data?: object) {
  const csrf = /csrf:"([^"]+)"/.exec(await (await page.request.get('/')).text())![1]!
  const res = await page.request.fetch('/api/layout', { method, data, headers: { 'x-csrf-token': csrf } })
  expect(res.ok()).toBe(true)
}
test.afterEach(async ({ page }) => api(page, 'DELETE'))

const top = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => Math.round(el.getBoundingClientRect().top - el.closest('.grid-item.block')!.getBoundingClientRect().top))

test('a folder with large icons: its icon is level with the apps of a group, its name stays in the tile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)
  await page.locator('[data-tile-group="System"] h2').click({ button: 'right' })
  await page.getByRole('menuitemcheckbox', { name: 'Als Ordner anzeigen' }).click()
  const folder = page.getByTestId('folder-tile')
  await expect(folder).toBeVisible()
  await api(page, 'POST', { iconSize: 'lg' })
  await page.reload()
  await expect(page.locator('.react-grid-layout .folder.size-20')).toBeVisible()
  await page.waitForTimeout(600)
  const over = await folder.evaluate((el) => el.querySelector('.on-wallpaper')!.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom)
  expect.soft(over, 'name below the tile').toBeLessThanOrEqual(0)
  expect(await top(page, '.react-grid-layout .folder')).toBe(await top(page, '.pane [data-size="lg"]'))
})

test("phone, large icons: Quadeck's own apps are level with a single app", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page)
  await page.locator('[data-app="ct:jellyfin"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Einzeln auf die Startseite' }).click()
  await expect(page.getByTestId('single-app').filter({ has: page.locator('[data-app="ct:jellyfin"]') })).toBeVisible()
  await api(page, 'POST', { iconSize: 'lg' })
  await page.reload()
  await expect(page.locator('.react-grid-layout .ownapp.size-20').first()).toBeVisible()
  await page.waitForTimeout(600)
  expect(await top(page, '.react-grid-layout .ownapp')).toBe(await top(page, '.lone [data-app="ct:jellyfin"] [data-size]'))
  // give the app its group back
  await page.locator('[data-app="ct:jellyfin"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Bearbeiten …' }).click()
  await page.getByRole('dialog', { name: 'Jellyfin bearbeiten' }).getByRole('button', { name: 'Auf automatisch zurücksetzen' }).click()
})

for (const width of [390, 660, 820])
  test(`the first server render gives a group the room it has afterwards (${width})`, async ({ page, browser, baseURL }) => {
    await page.setViewportSize({ width, height: 844 })
    await login(page)
    const plain = await browser.newPage({ baseURL, locale: 'de-DE', javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: { width, height: 844 } })
    await plain.goto('/')
    // from the top of the group to its first app, and below its last one
    const room = (p: Page) =>
      p.locator('[data-tile-group="System"]').evaluate((el) => {
        const tiles = [...el.querySelectorAll('[data-app]')].map((x) => x.getBoundingClientRect())
        const r = el.getBoundingClientRect()
        return [Math.min(...tiles.map((t) => t.top)) - r.top, r.bottom - Math.max(...tiles.map((t) => t.bottom))].map(Math.round)
      })
    const first = await room(plain)
    await plain.close()
    expect(first).toEqual(await room(page))
  })

test('customizing does not make a group taller', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)
  const sizes = () => page.locator('.grid-item.pane').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height))
  await page.waitForTimeout(600)
  const before = await sizes()
  await page.getByRole('button', { name: 'Anpassen' }).click()
  await page.waitForTimeout(800)
  expect(await sizes()).toEqual(before)
  expect(
    before.every((h) => (h + 16) % 108 === 0),
    before.join(),
  ).toBe(true)
})
