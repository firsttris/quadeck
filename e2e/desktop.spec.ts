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

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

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
