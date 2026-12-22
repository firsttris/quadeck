import { expect, type Page, test } from '@playwright/test'

// Runs after dashboard.spec.ts (password set there). The start page on a large screen, and where apps go when they are dragged.
const PASSWORD = 'e2e-password-123'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
}
const app = (page: Page, key: string) => page.locator(`[data-app="${key}"]`)
const icon = (page: Page, key: string) => app(page, key).locator('[data-size]')

async function drag(page: Page, key: string, to: { x: number; y: number }) {
  await page.waitForTimeout(500) // blocks in place
  const b = (await app(page, key).boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 + 12, b.y + b.height / 2 + 6, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: 20 })
  await page.mouse.up()
  await page.waitForTimeout(500)
}
async function resetLayout(page: Page) {
  await page.getByRole('button', { name: 'Ansicht', exact: true }).click()
  await page.getByRole('button', { name: 'Auf Auto-Layout zurücksetzen' }).click()
  await expect(page.getByText('Auto-Layout wiederhergestellt')).toBeVisible()
}
async function backToAutomatic(page: Page, key: string, name: string) {
  await app(page, key).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Bearbeiten …' }).click()
  await page
    .getByRole('dialog', { name: `${name} bearbeiten` })
    .getByRole('button', { name: 'Auf automatisch zurücksetzen' })
    .click()
}

test('a large screen is used up to both edges, and an app stays where it was put there', async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1300 })
  await login(page)
  const grid = (await page.locator('.desktop > [data-breakpoint]').boundingBox())!
  expect(grid.x).toBeLessThan(40)
  expect(grid.x + grid.width).toBeGreaterThan(2520)
  const cpu = (await page.getByTestId('grid-item-cpu').boundingBox())!
  expect(cpu.width).toBeLessThan(320) // more columns, not wider widgets

  await page.getByRole('button', { name: 'Anpassen' }).click()
  await drag(page, 'ct:jellyfin', { x: 1700, y: 500 })
  const single = page.getByTestId('single-app').filter({ has: app(page, 'ct:jellyfin') })
  await expect(single).toBeVisible()
  const x = async () => Math.round((await single.boundingBox())!.x)
  expect(Math.abs((await x()) - 1700)).toBeLessThan(160)
  const before = await x()
  await page.reload()
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
  await expect.poll(x).toBe(before)
  await page.getByRole('button', { name: 'Anpassen' }).click()
  await backToAutomatic(page, 'ct:jellyfin', 'Jellyfin')
  await resetLayout(page)
})

test('the first server render of a large screen: the apps of a group lie side by side, not on top of each other', async ({ page, browser, baseURL }) => {
  await login(page)
  const plain = await browser.newPage({ baseURL, locale: 'de-DE', javaScriptEnabled: false, storageState: await page.context().storageState(), viewport: { width: 2560, height: 1300 } })
  try {
    await plain.goto('/')
    const group = plain.locator('[data-tile-group="Media & Downloads"]')
    await expect(group.locator('[data-app]').first()).toBeVisible()
    const pane = (await group.boundingBox())!
    const boxes = await Promise.all((await group.locator('[data-app]').all()).map(async (el) => (await el.boundingBox())!))
    expect(boxes.length).toBeGreaterThan(1)
    expect(new Set(boxes.map((b) => `${Math.round(b.x)} ${Math.round(b.y)}`)).size).toBe(boxes.length)
    expect(boxes[0]!.x - pane.x).toBeLessThan(30) // from the left edge of the group on
  } finally {
    await plain.close()
  }
})

test('a removed widget does not decide where the others lie on a larger screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 2000 })
  await login(page)
  await page.getByRole('button', { name: 'Anpassen' }).click()
  const timers = page.getByTestId('grid-item-timers')
  const grid = (await page.locator('.desktop > [data-breakpoint]').boundingBox())!
  await page.waitForTimeout(500)
  const b = (await timers.boundingBox())!
  await page.mouse.move(b.x + 60, b.y + 40)
  await page.mouse.down()
  await page.mouse.move(b.x + 40, b.y + 50, { steps: 4 })
  await page.mouse.move(grid.x + 60, 1500, { steps: 20 })
  await page.mouse.up()
  await expect.poll(async () => Math.round((await timers.boundingBox())!.x - grid.x)).toBe(0)
  await timers.getByRole('button', { name: /entfernen/ }).click()
  await expect(timers).toHaveCount(0)

  await page.setViewportSize({ width: 2560, height: 1300 })
  const wide = page.locator('.desktop > [data-breakpoint="xxl"]')
  await expect(wide).toBeVisible()
  await page.waitForTimeout(500)
  const right = (r: { x: number; width: number }) => r.x + r.width
  expect(Math.abs(right((await page.getByTestId('grid-item-ram').boundingBox())!) - right((await wide.boundingBox())!))).toBeLessThan(5)
  await resetLayout(page)
})

test('an app moved to the right trades places with its neighbour instead of sending it down', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)
  await page.getByRole('button', { name: 'Anpassen' }).click()
  const tiles = page.getByTestId('grid-item-group:Media & Downloads').locator('[data-app]')
  /** The apps in reading order. */
  const order = async () => {
    const at = await tiles.evaluateAll((els) => els.map((el) => ({ key: (el as HTMLElement).dataset.app!, x: Math.round(el.getBoundingClientRect().x), y: Math.round(el.getBoundingClientRect().y) })))
    return at.sort((a, b) => a.y - b.y || a.x - b.x)
  }
  await page.waitForTimeout(500)
  const before = await order()
  const [first, second] = before
  const b = (await app(page, second!.key).boundingBox())!
  await drag(page, first!.key, { x: b.x + b.width / 2, y: b.y + b.height / 2 })
  const after = await order()
  expect(after.map((t) => t.key)).toEqual([second!.key, first!.key, ...before.slice(2).map((t) => t.key)])
  expect(after.map((t) => [t.x, t.y])).toEqual(before.map((t) => [t.x, t.y]))
  await resetLayout(page)
})

test('an app on its own lines up with the apps of a group beside it, at every icon size', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)
  await page.getByRole('button', { name: 'Anpassen' }).click()
  await app(page, 'ct:jellyfin').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Einzeln auf die Startseite' }).click()
  const single = page.getByTestId('single-app').filter({ has: app(page, 'ct:jellyfin') })
  await expect(single).toBeVisible()
  await page.getByRole('button', { name: 'Ansicht', exact: true }).click()
  for (const size of ['Klein', 'Mittel', 'Groß']) {
    await page.getByRole('radio', { name: size }).click()
    // how far the icon and the name are below the top of their block
    const depth = (key: string, block: string) =>
      app(page, key).evaluate((el, sel) => {
        const top = el.closest(sel)!.getBoundingClientRect().top
        return [el.querySelector('[data-size]')!, el.querySelector('.on-wallpaper')!].map((x) => Math.round(x.getBoundingClientRect().top - top))
      }, block)
    await expect(async () => {
      const [alone, grouped] = [await depth('ct:jellyfin', '.grid-item.block'), await depth('ct:immich-server', '.grid-item.pane')]
      for (const n of [0, 1]) expect(Math.abs(alone[n]! - grouped[n]!)).toBeLessThanOrEqual(1)
    }).toPass({ timeout: 4000 })
  }
  await page.getByRole('button', { name: 'Ansicht', exact: true }).click()
  await backToAutomatic(page, 'ct:jellyfin', 'Jellyfin')
  await resetLayout(page)
})

test('no address on hover; the button that starts customizing also ends it', async ({ page }) => {
  await login(page)
  const jellyfin = app(page, 'ct:jellyfin')
  await jellyfin.hover()
  await expect(jellyfin).not.toContainText('home.example')
  await expect(jellyfin.locator('[title]')).toHaveCount(0)
  await expect(icon(page, 'ct:jellyfin')).toBeVisible()

  const top = page.getByRole('banner')
  const place = (await top.getByRole('button', { name: 'Anpassen' }).boundingBox())!
  await top.getByRole('button', { name: 'Anpassen' }).click()
  await expect(page.getByRole('region', { name: 'Startseite anpassen' })).toBeVisible()
  const done = top.getByRole('button', { name: 'Fertig' })
  const at = (await done.boundingBox())!
  expect(Math.abs(at.x + at.width / 2 - (place.x + place.width / 2))).toBeLessThan(30)
  await done.click()
  await expect(page.getByRole('region', { name: 'Startseite anpassen' })).toHaveCount(0)
  await expect(top.getByRole('button', { name: 'Anpassen' })).toBeVisible()
})

test('an icon has one size: no handle to pull it bigger, and its × sits on its corner', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)
  await page.getByRole('button', { name: 'Anpassen' }).click()
  const tile = page.getByTestId('grid-item-ct:jellyfin')
  await expect(tile.locator('.react-resizable-handle')).toBeHidden()
  await expect(page.getByTestId('grid-item-cpu').locator('.react-resizable-handle')).toBeVisible()
  await page.getByRole('button', { name: 'Ansicht', exact: true }).click()
  for (const size of ['Klein', 'Mittel', 'Groß']) {
    await page.getByRole('radio', { name: size }).click()
    await page.waitForTimeout(400)
    for (const key of ['ct:jellyfin', 'host:vault.home.example']) {
      const i = (await icon(page, key).boundingBox())!
      const x = (await app(page, key).locator('.editx').boundingBox())!
      // its middle is within a few pixels of the icon's top right corner
      expect(Math.abs(x.x + x.width / 2 - (i.x + i.width))).toBeLessThan(8)
      expect(Math.abs(x.y + x.height / 2 - i.y)).toBeLessThan(8)
    }
  }
  await page.getByRole('button', { name: 'Ansicht', exact: true }).click()
  await resetLayout(page)
})

test('back on the start page everything lies where it was, from the first frame on', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)
  await expect(page.getByTestId('backups-widget')).toContainText('Server-Backup')
  // something was moved in this visit: the page must not come back with the layout from before
  await page.getByRole('button', { name: 'Anpassen' }).click()
  await drag(page, 'ct:jellyfin', { x: 700, y: 700 })
  await page.keyboard.press('e')
  await page.waitForTimeout(800)
  const read = () =>
    Object.fromEntries(
      [...document.querySelectorAll('.desktop .grid-item')].map((el) => {
        const r = el.getBoundingClientRect()
        return [el.getAttribute('data-testid') ?? '?', [r.x, r.y, r.width, r.height].map(Math.round).join(' ')]
      }),
    )
  const before = await page.evaluate(read)
  await page.getByRole('link', { name: 'Einstellungen' }).click()
  await expect(page).toHaveURL(/settings/)
  await page.waitForTimeout(500)
  // every frame after closing, for a second and a half
  await page.evaluate(
    `window.__frames = []; const read = ${read.toString()}; const t = performance.now(); (function f() { const now = read(); if (Object.keys(now).length) window.__frames.push(JSON.stringify(now)); if (performance.now() - t < 2500) requestAnimationFrame(f) })()`,
  )
  await page.getByRole('link', { name: /schließen/ }).click()
  await page.waitForTimeout(2700)
  const frames = await page.evaluate<string[]>('[...new Set(window.__frames)]')
  expect(frames.map((f) => JSON.parse(f))).toEqual([before])
  await page.getByRole('button', { name: 'Anpassen' }).click()
  await backToAutomatic(page, 'ct:jellyfin', 'Jellyfin')
  await resetLayout(page)
})

test('with a scrollbar that takes up room: the bars and the sections stay in place in every app', async ({ playwright, baseURL }) => {
  test.setTimeout(90_000) // opens every section of every app
  // Playwright hides scrollbars by default
  const browser = await playwright.chromium.launch({ executablePath: process.env.CHROMIUM_PATH, ignoreDefaultArgs: ['--hide-scrollbars'] })
  try {
    const page = await browser.newPage({ baseURL, locale: 'de-DE', viewport: { width: 1440, height: 1000 } })
    await login(page)
    const places = async () => {
      await page.waitForTimeout(400) // the window grows into place
      const x = async (sel: string) => Math.round((await page.locator(sel).first().boundingBox())!.x)
      return [await x('.dock'), await x('.topbar .searchbtn'), await x('#main')]
    }
    const seen = new Set<string>()
    const scrolls = new Set<boolean>()
    const dock = page.locator('.dock-app')
    for (let n = 0; n < (await dock.count()); n++) {
      await dock.nth(n).click()
      await expect(page.locator('.window-head')).toContainText((await dock.nth(n).locator('.dock-label').textContent())!)
      const sections = page.locator('.window-section')
      for (let s = 0; s < Math.max(1, await sections.count()); s++) {
        if (await sections.count()) {
          await sections.nth(s).click()
          await expect(sections.nth(s)).toHaveAttribute('aria-current', 'page')
        }
        seen.add((await places()).join(' '))
        scrolls.add(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight))
      }
    }
    expect([...scrolls].length).toBe(2) // short and long pages were among them
    expect([...seen]).toHaveLength(1)
  } finally {
    await browser.close()
  }
})

test('a group that is pulled narrower or wider always holds its apps, and what is below makes room at once', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)
  await page.getByRole('banner').getByRole('button', { name: 'Anpassen' }).click()
  const pane = page.locator('.grid-item.pane').filter({ has: page.getByRole('heading', { name: 'Media & Downloads' }) })
  await page.waitForTimeout(500)
  /** What sticks out of the group, or lies on it. */
  const wrong = () =>
    pane.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const out: string[] = []
      for (const app of el.querySelectorAll<HTMLElement>('[data-app]')) {
        const a = app.getBoundingClientRect()
        if (a.bottom > r.bottom + 1 || a.right > r.right + 1) out.push(`${app.dataset.app} sticks out`)
      }
      for (const other of el.parentElement!.children) {
        const o = other.getBoundingClientRect()
        if (other !== el && other.matches('.grid-item') && o.left < r.right - 1 && o.right > r.left + 1 && o.top < r.bottom - 1 && o.bottom > r.top + 1)
          out.push(`${(other as HTMLElement).dataset.testid} overlaps`)
      }
      return out
    })
  const height = async () => (await pane.boundingBox())!.height
  const start = await height()
  const edge = (await pane.locator(':scope > .react-resizable-handle-se').boundingBox())!
  const [x, y] = [edge.x + edge.width / 2, edge.y + edge.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  let tallest = 0
  for (const dx of [-60, -110, -150, -200, -240, -180, -90, 0]) {
    await page.mouse.move(x + dx, y, { steps: 4 })
    await page.waitForTimeout(400) // others have glided aside
    expect.soft(await wrong(), `pulled by ${dx}`).toEqual([])
    tallest = Math.max(tallest, await height())
  }
  expect(tallest).toBeGreaterThan(start + 80) // it had more rows in between
  expect(Math.abs((await height()) - start)).toBeLessThan(20)
  await page.mouse.up()
  await resetLayout(page)
})

for (const width of [390, 820, 1280, 1920, 2560])
  test(`apps are about equally far apart in every group, with room to its edge (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await login(page)
    await page.waitForTimeout(500)
    const steps = async () => {
      const groups = await page.getByTestId('tile-group').evaluateAll((all) =>
        all.map((g) => {
          const pane = g.getBoundingClientRect()
          const icons = [...g.querySelectorAll('[data-app]')].map((a) => a.getBoundingClientRect())
          const row = icons.filter((r) => r.top === icons[0]!.top).map((r) => r.x + r.width / 2)
          return { left: icons[0]!.x - pane.x, width: icons[0]!.width, step: row[1] ? row[1] - row[0]! : undefined }
        }),
      )
      return { left: groups.map((g) => g.left), widths: groups.map((g) => g.width), steps: groups.flatMap((g) => g.step ?? []) }
    }
    const s = await steps()
    for (const list of Object.values(s)) expect(Math.max(...list) - Math.min(...list), JSON.stringify(s)).toBeLessThanOrEqual(12)
    // names keep their distance, and so does the × of the last app
    await page.getByRole('banner').getByRole('button', { name: 'Anpassen' }).click()
    const tight = await page.getByTestId('tile-group').evaluateAll((all) =>
      all.flatMap((g) => {
        const pane = g.getBoundingClientRect()
        return [...g.querySelectorAll<HTMLElement>('[data-app] .truncate, [data-app] button')].flatMap((el) => {
          const r = el.getBoundingClientRect()
          const room = Math.min(r.left - pane.left, pane.right - r.right)
          return room < (el.tagName === 'BUTTON' ? 3 : 8) ? `${el.textContent || el.ariaLabel}: ${room}` : []
        })
      }),
    )
    expect(tight).toEqual([])
  })

test('a group can be pulled as tall as the one beside it, stays so, and takes apps on its empty part', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)
  await page.getByRole('button', { name: 'Anpassen' }).click()
  const pane = (name: string) => page.locator('.grid-item.pane').filter({ has: page.locator(`[data-tile-group="${name}"]`) })
  const bottom = async (name: string) => {
    const b = (await pane(name).boundingBox())!
    return Math.round(b.y + b.height)
  }
  const pull = async (name: string, dx: number, dy: number) => {
    await page.waitForTimeout(500)
    const b = (await pane(name).locator(':scope > .react-resizable-handle-se').boundingBox())!
    await page.mouse.move(b.x + 10, b.y + 10)
    await page.mouse.down()
    await page.mouse.move(b.x + 10 + dx, b.y + 10 + dy, { steps: 12 })
    await page.mouse.up()
    await page.waitForTimeout(500)
  }
  const flat = await bottom('System')
  await pull('Media & Downloads', -230, 0) // two columns, two rows
  expect(await bottom('Media & Downloads')).toBeGreaterThan(flat + 80)
  await pull('System', 0, (await bottom('Media & Downloads')) - flat)
  expect(await bottom('System')).toBe(await bottom('Media & Downloads'))
  await page.reload()
  await page.getByRole('img', { name: 'live verbunden' }).waitFor()
  await expect.poll(() => bottom('System')).toBe(await bottom('Media & Downloads'))

  await page.getByRole('button', { name: 'Anpassen' }).click()
  const s = (await pane('System').boundingBox())!
  await drag(page, 'ct:qbittorrent', { x: s.x + s.width / 2, y: s.y + s.height - 30 })
  await expect(page.locator('[data-tile-group="System"]').locator('[data-app="ct:qbittorrent"]')).toBeVisible()
  await backToAutomatic(page, 'ct:qbittorrent', 'qBittorrent')

  await pull('System', 0, -300) // back to what its apps need
  expect(await bottom('System')).toBe(flat)
  await resetLayout(page)
})

/** The handle in the corner of a group, picked up. */
async function grabCorner(page: Page, group: string) {
  const pane = page.locator('.grid-item.pane').filter({ has: page.locator(`[data-tile-group="${group}"]`) })
  await pane.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(500) // blocks in place
  const b = (await pane.locator(':scope > .react-resizable-handle-se').boundingBox())!
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  return { pane, x, y }
}

test('a group that was pulled taller keeps its height when it is pulled narrower and back in one go', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)
  await page.getByRole('button', { name: 'Anpassen' }).click()
  const first = await grabCorner(page, 'Media & Downloads')
  const height = async () => Math.round((await first.pane.boundingBox())!.height)
  const auto = await height()
  await page.mouse.move(first.x, first.y + 72, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(500)
  const taller = await height()
  expect(taller).toBe(auto + 72)

  const { x, y } = await grabCorner(page, 'Media & Downloads')
  await page.mouse.move(x - 230, y, { steps: 10 }) // two columns: its apps need more than that
  await page.waitForTimeout(400)
  expect(await height()).toBeGreaterThan(taller)
  await page.mouse.move(x, y)
  await page.mouse.up()
  await page.waitForTimeout(500)
  expect(await height()).toBe(taller)
  await resetLayout(page)
})

for (const width of [360, 1040])
  test(`large icons stay inside a group that is one column wide (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await login(page)
    await page.getByRole('button', { name: 'Anpassen' }).click()
    const view = page.getByRole('button', { name: 'Ansicht', exact: true })
    await view.click()
    await page.getByRole('radio', { name: 'Groß' }).click()
    await view.click()
    const { pane, x, y } = await grabCorner(page, 'System')
    await page.mouse.move(x - 200, y, { steps: 10 })
    await page.mouse.up()
    await page.waitForTimeout(500)
    const room = await pane.evaluate((el) => {
      const p = el.getBoundingClientRect()
      const i = el.querySelector('[data-size]')!.getBoundingClientRect()
      return { pane: p.width, left: i.left - p.left, right: p.right - i.right }
    })
    expect(Math.min(room.left, room.right), JSON.stringify(room)).toBeGreaterThanOrEqual(0)
    await resetLayout(page)
  })

test('two groups one below the other end level with one of three rows, and their apps are level with its apps', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)
  const csrf = /csrf:"([^"]+)"/.exec(await (await page.request.get('/')).text())![1]!
  const group = (name: string, x: number, y: number, w: number) => ({ i: `group:${name}`, x, y, w, h: 0 })
  const items = [group('Media & Downloads', 0, 0, 1), group('Smart Home', 1, 0, 2), group('System', 1, 6, 2)]
  const saved = await page.request.post('/api/layout', { data: { scope: 'page', breakpoint: 'lg', items }, headers: { 'x-csrf-token': csrf } })
  expect(saved.ok()).toBe(true)
  for (const size of ['Klein', 'Groß', 'Mittel']) {
    await page.reload()
    await page.getByRole('img', { name: 'live verbunden' }).waitFor()
    await page.getByRole('button', { name: 'Anpassen' }).click()
    await page.getByRole('button', { name: 'Ansicht', exact: true }).click()
    await page.getByRole('radio', { name: size }).click()
    await page.getByRole('button', { name: 'Ansicht', exact: true }).click() // closed again
    await page.waitForTimeout(600)
    const at = await page.evaluate(() => {
      const group = (name: string) => {
        const el = document.querySelector(`[data-tile-group="${name}"]`)!
        return {
          bottom: el.closest('.grid-item')!.getBoundingClientRect().bottom,
          icons: [...el.querySelectorAll('[data-size]')].map((i) => Math.round(i.getBoundingClientRect().top)).sort((a, b) => a - b),
        }
      }
      return { tall: group('Media & Downloads'), upper: group('Smart Home'), lower: group('System') }
    })
    const rows = at.tall.icons.length
    expect(rows).toBeGreaterThanOrEqual(4)
    expect(at.upper.icons[0], size).toBe(at.tall.icons[0])
    expect(at.lower.icons[0], size).toBe(at.tall.icons[2])
    // with three rows it would end where the other two do
    expect(at.tall.bottom - (rows - 3) * 108, size).toBeCloseTo(at.lower.bottom, 0)
  }
  await resetLayout(page)
})
