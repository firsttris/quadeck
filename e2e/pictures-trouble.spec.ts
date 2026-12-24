import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { THEMES } from '../src/lib/theme'

// Runs after dashboard.spec.ts (password set there). The picture search when something goes wrong, and the widgets on a bright picture.
const PASSWORD = 'e2e-password-123'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
}

async function openSearch(page: Page) {
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Bilder suchen …' }).click()
  return page.getByRole('dialog', { name: 'Hintergrundbild suchen' })
}

async function upload(page: Page, name: string, mimeType: string, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^(Anderes|Eigenes) Bild …$/ }).click()
  await (await chooser).setFiles({ name, mimeType, buffer })
}

const remove = async (page: Page) => {
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Eigenes Bild löschen' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'harbor')
}

/** A first page of 24 pictures; the next one is refused. */
const refuseMore = (page: Page) =>
  page.route('**/api/wallpapers/search?*', (r) =>
    new URL(r.request().url()).searchParams.get('page') === '1'
      ? r.fulfill({
          json: { more: true, items: Array.from({ length: 24 }, (_, n) => ({ source: 'wallhaven', id: `p${n}`, title: `Bild ${n}`, page: 'https://wallhaven.cc/w/x', width: 3840, height: 2160 })) },
        })
      : r.fulfill({ status: 503, json: { error: 'Wallhaven nimmt gerade keine weiteren Anfragen an' } }),
  )

test('an own picture has no author, also when the answer about the one before comes late', async ({ page }) => {
  await login(page)
  const dialog = await openSearch(page)
  await dialog.getByRole('radio', { name: 'Wikimedia Commons' }).click()
  await dialog.getByRole('button', { name: 'Coast' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText(/Bild:.*Demo & Co/)).toBeVisible()

  let release = () => {}
  const held = new Promise<void>((done) => {
    release = done
  })
  await page.route('**/api/wallpapers/chosen', async (r) => {
    const response = await r.fetch()
    await held
    await r.fulfill({ response })
  })
  const asked = page.waitForRequest('**/api/wallpapers/chosen')
  await page.reload()
  await asked
  const sent = page.waitForResponse((r) => r.url().endsWith('/api/wallpaper') && r.request().method() === 'PUT')
  await upload(page, 'mine.jpg', 'image/jpeg', readFileSync('fixtures/demo/wallpapers/snow.jpg'))
  await sent
  await page.waitForTimeout(300)
  const answered = page.waitForResponse('**/api/wallpapers/chosen')
  release()
  await answered
  await page.waitForTimeout(300)
  await expect(page.getByText(/Bild:/)).toBeHidden({ timeout: 1000 })
  await remove(page)
})

test('no more pictures: the reason is where the button is', async ({ page }) => {
  await login(page)
  await refuseMore(page)
  const dialog = await openSearch(page)
  await dialog.getByRole('button', { name: 'Mehr laden' }).click()
  await expect(dialog.getByRole('alert')).toBeInViewport()
})

test('keyboard: a picture that cannot be fetched keeps the focus', async ({ page }) => {
  await login(page)
  await refuseMore(page)
  await page.route('**/api/wallpapers/chosen', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 502, json: { error: 'Wallhaven ist gerade nicht erreichbar' } }) : r.continue()))
  const dialog = await openSearch(page)
  const picture = dialog.getByRole('button', { name: 'Bild 3', exact: true })
  await picture.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Wallhaven ist gerade nicht erreichbar')).toBeVisible()
  await expect(picture).toBeFocused({ timeout: 1000 })
})

test('keyboard: "Mehr laden" keeps the focus', async ({ page }) => {
  await login(page)
  await refuseMore(page)
  const dialog = await openSearch(page)
  const more = dialog.getByRole('button', { name: 'Mehr laden' })
  await more.focus()
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('alert')).toBeAttached()
  await expect(more).toBeFocused({ timeout: 1000 })
})

for (const theme of THEMES)
  test(`widgets: small text is readable on a ${theme === 'light' ? 'black' : 'white'} picture (${theme})`, async ({ page }) => {
    await login(page)
    await page.evaluate((t) => localStorage.setItem('quadeck-theme', t), theme)
    await page.goto('/settings')
    const picture = await page.evaluate(
      (color) => {
        const c = document.createElement('canvas')
        c.width = 1920
        c.height = 1080
        const g = c.getContext('2d')!
        g.fillStyle = color
        g.fillRect(0, 0, c.width, c.height)
        return c.toDataURL('image/png').split(',')[1]!
      },
      theme === 'light' ? '#000' : '#fff',
    )
    await upload(page, 'plain.png', 'image/png', Buffer.from(picture, 'base64'))
    await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'own')
    await page.goto('/')
    await page.getByRole('img', { name: 'live verbunden' }).waitFor()
    await page.waitForTimeout(1500)
    const texts = await page.locator('.grid-item.card').evaluateAll((cards) => {
      const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const seen: { text: string; color: number[]; x: number; y: number }[] = []
      for (const card of cards)
        for (const el of card.querySelectorAll<HTMLElement>('*')) {
          const text = [...el.childNodes]
            .filter((n) => n.nodeType === 3)
            .map((n) => n.textContent!.trim())
            .join('')
          const r = el.getBoundingClientRect()
          const c = card.getBoundingClientRect()
          if (!text || el instanceof SVGElement || r.width < 4 || r.bottom > innerHeight - 100 || r.top < c.top || r.bottom > c.bottom) continue
          g.clearRect(0, 0, 1, 1)
          g.fillStyle = getComputedStyle(el).color
          g.fillRect(0, 0, 1, 1)
          seen.push({ text: text.slice(0, 20), color: [...g.getImageData(0, 0, 1, 1).data], x: r.left + r.width / 2, y: r.top + r.height / 2 })
        }
      return seen
    })
    await page.addStyleTag({ content: '.grid-item.card * { color: transparent !important }' })
    await page.waitForTimeout(500)
    const shot = (await page.screenshot()).toString('base64')
    const result = await page.evaluate(
      async ({ shot, texts }) => {
        const img = new Image()
        img.src = `data:image/png;base64,${shot}`
        await img.decode()
        const c = document.createElement('canvas')
        c.width = img.width
        c.height = img.height
        const g = c.getContext('2d')!
        g.drawImage(img, 0, 0)
        const lum = (p: ArrayLike<number>) => [0.2126, 0.7152, 0.0722].reduce((s, w, i) => s + w * (p[i]! / 255 <= 0.04045 ? p[i]! / 255 / 12.92 : ((p[i]! / 255 + 0.055) / 1.055) ** 2.4), 0)
        return texts.map((t) => {
          const under = [...g.getImageData(t.x, t.y, 1, 1).data]
          const [hi, lo] = [lum(t.color), lum(under)].sort((a, b) => b - a) as [number, number]
          return { ...t, under, ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100 }
        })
      },
      { shot, texts },
    )
    expect.soft(result.filter((r) => r.ratio < 4.5).map((r) => `${r.text}: ${r.ratio}`)).toEqual([])
    await remove(page)
  })

test('widgets: a button that is a link looks like any other button', async ({ page }) => {
  await login(page)
  const link = page.locator('.grid-item.card').getByRole('link', { name: 'Zu den Updates' })
  const color = () => link.evaluate((el) => getComputedStyle(el).color)
  const expected = await link.evaluate((el) => {
    const button = document.createElement('button')
    button.className = 'btn'
    el.after(button)
    const { color } = getComputedStyle(button)
    button.remove()
    return color
  })
  expect(await color()).toBe(expected)
})
