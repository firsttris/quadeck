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
  // the window grows into place
  await page.locator('.window').evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((x) => x.finished.catch(() => undefined)))
  })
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

test('large screen: the desktop around the window does not jump to another brightness once the window has opened', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
  // hold the opening right before its end
  await page.evaluate(() => {
    new MutationObserver((_, seen) => {
      const opening = document.querySelector('.window')?.getAnimations()[0]
      if (!opening) return
      seen.disconnect()
      opening.pause()
      opening.currentTime = Number(opening.effect!.getComputedTiming().endTime) - 1
    }).observe(document.body, { childList: true, subtree: true })
  })
  await page.getByRole('navigation', { name: 'Dock' }).getByRole('link', { name: 'Netzwerk' }).click()
  await expect(page.locator('.window-head')).toContainText('Netzwerk')
  await expect.poll(() => page.locator('.window').evaluate((el) => el.getAnimations()[0]?.playState)).toBe('paused')
  /** Mean brightness (0-255) of the strip left of the window. */
  const brightness = async () => {
    const png = (await page.screenshot({ clip: { x: 0, y: 200, width: 16, height: 400 } })).toString('base64')
    return page.evaluate(async (data) => {
      const img = new Image()
      img.src = `data:image/png;base64,${data}`
      await img.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const px = ctx.getImageData(0, 0, img.width, img.height).data
      return px.reduce((sum, v, i) => (i % 4 === 3 ? sum : sum + v), 0) / ((px.length / 4) * 3)
    }, png)
  }
  const opening = await brightness()
  await page.locator('.window').evaluate((el) => el.getAnimations()[0]!.finish())
  await expect.poll(() => page.locator('.window').evaluate((el) => el.getAnimations().length)).toBe(0)
  expect(Math.abs((await brightness()) - opening)).toBeLessThan(3)
})
