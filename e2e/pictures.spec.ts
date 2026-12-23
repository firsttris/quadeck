import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'

// Runs after dashboard.spec.ts (password set there). The search for a wallpaper, answered from fixtures/demo/wallpapers, and the look of the groups.
const PASSWORD = 'e2e-password-123'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
}

test('wallpaper: found on the internet, set with a click, with its author, until it is deleted', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => new URL(r.url()).hostname !== '127.0.0.1' && r.url().startsWith('http') && outside.push(r.url()))
  await login(page)
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Bilder suchen …' }).click()
  const dialog = page.getByRole('dialog', { name: 'Hintergrundbild suchen' })
  const pictures = dialog.getByRole('list', { name: 'Gefundene Bilder' }).getByRole('button')
  await expect(pictures).toHaveCount(6) // the popular ones, without typing anything
  await expect
    .poll(() =>
      pictures
        .first()
        .locator('img')
        .evaluate((el: HTMLImageElement) => el.naturalWidth),
    )
    .toBeGreaterThan(100)

  await dialog.getByRole('radio', { name: 'Openverse' }).click()
  await expect(pictures).toHaveCount(4)
  await expect(dialog.getByRole('link', { name: /Demo Photographer · CC BY 2\.0/ }).first()).toBeVisible()
  await dialog.getByRole('radio', { name: 'Wikimedia Commons' }).click()
  const asked = page.waitForRequest((r) => r.url().includes('/api/wallpapers/search') && r.url().includes('q=sea'))
  await dialog.getByRole('button', { name: 'Meer' }).click()
  await asked
  await expect(dialog.getByRole('searchbox', { name: 'Suchbegriff' })).toHaveValue('sea')
  await dialog.getByRole('button', { name: 'Coast' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'own')
  const credit = page.getByText(/Bild:.*Demo & Co · CC BY-SA 4\.0 · Wikimedia Commons/)
  await expect(credit).toBeVisible()
  await page.reload()
  await expect(credit).toBeVisible()
  await expect(credit.getByRole('link', { name: 'Coast' })).toHaveAttribute('href', 'https://commons.wikimedia.org/wiki/File:Demo_2.jpg')
  expect((await page.request.get('/api/wallpaper')).headers()['content-type']).toBe('image/jpeg')

  // a picture of my own instead: its author is me
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Anderes Bild …' }).click()
  await (await chooser).setFiles({ name: 'mine.jpg', mimeType: 'image/jpeg', buffer: readFileSync('fixtures/demo/wallpapers/snow.jpg') })
  await expect(credit).toBeHidden()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Eigenes Bild löschen' })).toBeVisible()
  await expect(credit).toBeHidden()
  await page.getByRole('button', { name: 'Eigenes Bild löschen' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'harbor')
  expect(outside).toEqual([])
})

test('wallpaper search: a source that refuses says so, another one still works; not without a login', async ({ page, browser, baseURL }) => {
  await login(page)
  await page.route('**/api/wallpapers/search?source=openverse*', (r) => r.fulfill({ status: 503, json: { error: 'Openverse nimmt gerade keine weiteren Anfragen an' } }))
  await page.locator('.desktop').click({ button: 'right', position: { x: 700, y: 500 } })
  await page.getByRole('menuitem', { name: 'Bilder suchen …' }).click()
  const dialog = page.getByRole('dialog', { name: 'Hintergrundbild suchen' })
  await dialog.getByRole('radio', { name: 'Openverse' }).click()
  await expect(dialog.getByRole('alert')).toContainText('keine weiteren Anfragen')
  await dialog.getByRole('radio', { name: 'Wallhaven' }).click()
  await expect(dialog.getByRole('list', { name: 'Gefundene Bilder' }).getByRole('button')).toHaveCount(6)
  await expect(dialog.getByRole('alert')).toBeHidden()

  const other = await browser.newContext({ baseURL })
  for (const path of ['/api/wallpapers/search?source=wallhaven', '/api/wallpapers/preview?source=wallhaven&id=demo1a', '/api/wallpapers/chosen'])
    expect((await other.request.get(path)).status()).toBe(401)
  await other.close()
  expect((await page.request.get('/api/wallpapers/preview?source=wallhaven&id=never-found')).status()).toBe(404)
  expect((await page.request.get('/api/wallpapers/search?source=elsewhere')).status()).toBe(400)
})

test('groups without a frame: kept per browser, the pane shows on hover and while customizing', async ({ page }) => {
  await login(page)
  const pane = page.locator('.grid-item.pane').first()
  const framed = () => pane.evaluate((el) => getComputedStyle(el).boxShadow !== 'none')
  expect(await framed()).toBe(true)
  await page.goto('/settings')
  await page.getByRole('radio', { name: 'Ohne Rahmen' }).click()
  await page.goto('/')
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
  await page.mouse.move(700, 5)
  await expect.poll(framed).toBe(false)
  await pane.hover()
  await expect.poll(framed).toBe(true)
  await page.mouse.move(700, 5)
  await expect.poll(framed).toBe(false)
  await page.getByRole('banner').getByRole('button', { name: 'Anpassen' }).click()
  await expect.poll(framed).toBe(true)
  await page.getByRole('button', { name: 'Ansicht', exact: true }).click()
  await page.getByRole('radio', { name: 'Glas' }).click()
  await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()
  await page.mouse.move(700, 5)
  await expect.poll(framed).toBe(true)
})
