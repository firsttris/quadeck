import { expect, type Page, test } from '@playwright/test'

// Runs after dashboard.spec.ts (password set there). An open app is a window on the desktop.
const PASSWORD = 'e2e-password-123'

async function open(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
  await page.getByRole('navigation', { name: 'Dock' }).getByRole('link', { name: 'Netzwerk' }).click()
  await expect(page.locator('.window-head')).toContainText('Netzwerk')
  await page.waitForTimeout(500) // the window grows into place
  return (await page.locator('.window').boundingBox())!
}

for (const [width, height] of [
  [1440, 900],
  [1920, 1080],
  [3440, 1440],
] as const)
  test(`large screen (${width}): the desktop shows around the window, which is as wide as its content`, async ({ page }) => {
    const w = await open(page, width, height)
    const room = (await page.locator('.shell').boundingBox())!.width // without the room for the scrollbar
    expect(w.x).toBeGreaterThanOrEqual(20)
    expect(Math.abs(w.x - (room - w.x - w.width))).toBeLessThanOrEqual(1) // centered
    expect(w.width).toBeLessThanOrEqual(1680)
    const main = (await page.locator('#main').boundingBox())!
    expect(w.width - main.width).toBeLessThanOrEqual(2) // its border
    expect(w.y).toBeGreaterThan(52 + 8) // free of the top bar
    // a page that ends early: the window ends above the dock
    await page.goto('/settings')
    await page.getByRole('img', { name: 'live verbunden' }).waitFor()
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    const [end, dock] = [(await page.locator('.window').boundingBox())!, (await page.locator('.dock').boundingBox())!]
    expect(end.y + end.height).toBeLessThanOrEqual(dock.y - 8)
  })

test('phone: an app fills the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await page.goto('/network')
  await page.waitForTimeout(500)
  const w = (await page.locator('.window').boundingBox())!
  expect([w.x, w.y, w.width]).toEqual([0, 52, (await page.locator('.shell').boundingBox())!.width])
})
