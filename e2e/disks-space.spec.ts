import { expect, type Page, test } from '@playwright/test'

// Demo: fixtures/demo/space.json (made-up folders per file system), scanned in about a second.
const PASSWORD = 'e2e-password-123'
const SHOTS = process.env.QUADECK_SHOTS

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
}

test('a scan shows which folders use a disk; rings, list and path lead through them', async ({ page }) => {
  await login(page)
  await page.goto('/disks')
  await page.getByRole('region', { name: 'Platte sda' }).getByRole('link', { name: 'Was belegt den Platz?' }).click()
  await expect(page).toHaveURL(/tab=space&mount=%2Fmnt%2Fdisk1/)

  const panel = page.getByRole('region', { name: '/mnt/disk1' })
  await panel.getByRole('button', { name: 'Scannen', exact: true }).click()
  await expect(panel.getByRole('progressbar', { name: 'Fortschritt des Scans' })).toBeVisible()

  const list = panel.getByRole('list', { name: 'Inhalt nach Größe' })
  await expect(list.getByRole('listitem').first()).toContainText('Serien')
  await expect(panel).toContainText(/Stand: gerade · \d+ Dateien und Ordner/)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/space.png`, fullPage: true })

  // a tooltip names what is under the mouse, two levels out
  const rings = panel.getByTestId('space-rings')
  await rings.locator('[data-path="/mnt/disk1/Backup/laptop"]').hover()
  await expect(panel.getByTestId('space-tip')).toContainText('Backup/laptop')

  // straight to a folder further out, then up through the middle
  await rings.locator('[data-path="/mnt/disk1/Backup/laptop"]').click()
  await expect(page).toHaveURL(/path=%2Fmnt%2Fdisk1%2FBackup%2Flaptop/)
  await expect(list.getByRole('listitem').first()).toContainText('data')
  await panel.getByRole('button', { name: 'Eine Ebene höher: /mnt/disk1/Backup' }).click()
  await expect(list.getByRole('listitem').first()).toContainText('laptop')

  // the list leads down as well, the path back; the result survives a reload
  await list
    .getByRole('link', { name: /Fotos|laptop/ })
    .first()
    .click()
  await page.reload()
  await expect(list.getByRole('listitem').first()).toContainText('data')
  await panel.getByRole('navigation', { name: 'Pfad' }).getByRole('link', { name: '/mnt/disk1' }).click()
  await list.getByRole('link', { name: /Downloads/ }).click()
  await panel.getByRole('link', { name: 'Im Datei-Explorer öffnen' }).click()
  await expect(page).toHaveURL(/\/files\?path=%2Fmnt%2Fdisk1%2FDownloads/)
})

test('the system disk is shown only after unlocking', async ({ page }) => {
  await login(page)
  await page.goto('/disks?tab=space&mount=%2F')
  const panel = page.getByRole('region', { name: '/', exact: true })
  await expect(panel).toContainText('erst nach dem Entsperren')
  await panel.getByRole('button', { name: 'Entsperren' }).click()
  const dialog = page.getByRole('dialog', { name: 'Aktionen entsperren' })
  await dialog.getByLabel('Passwort').fill(PASSWORD)
  await dialog.getByRole('button', { name: 'Entsperren' }).click()
  await panel.getByRole('button', { name: 'Scannen', exact: true }).click()
  const list = panel.getByRole('list', { name: 'Inhalt nach Größe' })
  await expect(list).toContainText('swapfile')
  // no way into the file explorer: it never shows system folders
  await expect(panel.getByRole('link', { name: 'Im Datei-Explorer öffnen' })).toHaveCount(0)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/space-system.png`, fullPage: true })
})

test('the scan is followed further after a request in between failed', async ({ page }) => {
  await login(page)
  let polls = 0
  await page.route('**/api/disks/space?*', async (route) => {
    // the first answer after the start still arrives, the next one is lost (server restarts, Wi-Fi gone)
    if (++polls === 3) return route.fulfill({ status: 503, json: { error: 'gerade nicht erreichbar' } })
    await route.continue()
  })
  await page.goto('/disks?tab=space&mount=%2Fmnt%2Fdisk2')
  const panel = page.getByRole('region', { name: '/mnt/disk2' })
  await panel.getByRole('button', { name: 'Scannen', exact: true }).click()
  await expect(page.getByText('gerade nicht erreichbar')).toBeVisible()
  await expect(panel.getByRole('list', { name: 'Inhalt nach Größe' }).getByRole('listitem').first()).toBeVisible({ timeout: 10_000 })
})
