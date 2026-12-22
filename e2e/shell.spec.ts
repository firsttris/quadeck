import { expect, type Page, test } from '@playwright/test'

// Runs after dashboard.spec.ts (password set there). The fixed parts of the desktop (top bar, window
// header, dock) lie over the page: they must not hide what the user needs to see.
const PASSWORD = 'e2e-password-123'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
}

/** Tabs through the page and returns the focused elements whose middle is under a bar. */
async function hiddenFocus(page: Page, key: 'Tab' | 'Shift+Tab') {
  const found: string[] = []
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press(key)
    const bar = await page.evaluate(() => {
      const el = document.activeElement
      if (!el?.closest('main')) return null
      const r = el.getBoundingClientRect()
      const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return at?.closest('.dock, .topbar, .window-head')?.classList[0] ?? null
    })
    if (bar) found.push(`stop ${i + 1} is under .${bar}`)
  }
  return found
}

for (const [device, viewport] of [
  ['desktop', { width: 1000, height: 700 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`keyboard focus is never hidden under the dock or the window header (${device})`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await login(page)
    await page.goto('/users')
    await page.getByRole('img', { name: 'live verbunden' }).waitFor()
    await page.getByTestId('account').first().focus()
    expect.soft(await hiddenFocus(page, 'Tab'), 'forwards').toEqual([])
    // from the end of the page back up
    await page.locator('main').getByRole('button').last().focus()
    expect.soft(await hiddenFocus(page, 'Shift+Tab'), 'backwards').toEqual([])
  })

test('a message shows above the dock, not on it', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: 'Anpassen', exact: true }).click()
  await page.getByRole('button', { name: 'Ansicht', exact: true }).click()
  await page.getByRole('button', { name: 'Auf Auto-Layout zurücksetzen' }).click()
  const message = page.getByText('Auto-Layout wiederhergestellt')
  await expect(message).toBeVisible()
  const [m, dock] = [(await message.boundingBox())!, (await page.getByRole('navigation', { name: 'Dock' }).boundingBox())!]
  expect(m.y + m.height).toBeLessThanOrEqual(dock.y)
})
