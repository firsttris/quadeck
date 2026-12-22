import { expect, type Page, test } from '@playwright/test'

// Demo: a pretend shell (no process is started), so this runs the whole path –
// unlock, helper session, output stream, input – without handing out a real shell.
const PASSWORD = 'e2e-password-123'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
}

async function unlockIfAsked(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Aktionen entsperren' })
  if (await dialog.isVisible({ timeout: 2000 }).catch(() => false)) {
    await dialog.getByLabel('Passwort').fill(PASSWORD)
    await dialog.getByRole('button', { name: 'Entsperren' }).click()
    await expect(dialog).toBeHidden()
  }
}

test('terminal: off by default, switch on, shell and container shell in tabs, switch off', async ({ page }) => {
  await login(page)
  await page.getByRole('navigation').getByRole('link', { name: 'Terminal' }).click()
  await expect(page).toHaveURL('/terminal')
  const card = page.getByRole('region', { name: 'Terminal im Browser' })
  await expect(card).toContainText('standardmäßig aus')
  await card.getByLabel('Terminal einschalten').check()
  await expect(card.getByLabel('Nur aus dem Heimnetz')).toBeChecked()
  await card.getByRole('button', { name: 'Speichern' }).click()
  await unlockIfAsked(page)
  await expect(page.getByRole('status')).toContainText('Terminal eingeschaltet')

  await page.getByRole('button', { name: 'Shell öffnen' }).click()
  await unlockIfAsked(page)
  const screen = page.getByTestId('terminal-view').locator('.xterm-rows')
  await expect(screen).toContainText('Quadeck demo')
  // the screen reaches down to the dock (the hint is all that is between them)
  const dock = (await page.getByRole('navigation', { name: 'Dock' }).boundingBox())!
  const bottom = await page.getByTestId('terminal-view').evaluate((el) => el.getBoundingClientRect().bottom)
  expect(dock.y - bottom).toBeLessThan(80)
  await page.getByTestId('terminal-view').locator('.xterm').click()
  await page.keyboard.type('help')
  await page.keyboard.press('Enter')
  await expect(screen).toContainText('Try: ls, uptime')
  await page.keyboard.type('podman ps')
  await page.keyboard.press('Enter')
  await expect(screen).toContainText('jellyfin')

  // a container shell from the Units page
  await page.goto('/units?filter=container')
  await page.getByRole('button', { name: 'Aktionen für caddy.service' }).click()
  await page.getByRole('menuitem', { name: 'Shell im Container' }).click()
  await expect(page).toHaveURL('/terminal')
  const tabs = page.getByRole('tablist', { name: 'Sitzungen' })
  await expect(tabs.getByRole('tab', { name: /caddy/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('terminal-view').filter({ visible: true }).locator('.xterm-rows')).toContainText('container caddy')
  // the shell from before is still there after navigating away (reattached with its screen)
  await tabs.getByRole('tab', { name: /@/ }).click()
  await expect(page.getByTestId('terminal-view').filter({ visible: true }).locator('.xterm-rows')).toContainText('jellyfin')

  // exit ends a session, × closes one
  await page.getByTestId('terminal-view').filter({ visible: true }).locator('.xterm').click()
  await page.keyboard.type('exit')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('terminal-view').filter({ visible: true }).locator('.xterm-rows')).toContainText('[Sitzung beendet]')
  await tabs.getByRole('button', { name: 'caddy schließen' }).click()
  await expect(tabs.getByRole('tab', { name: /caddy/ })).toHaveCount(0)

  // a job hint opens a new shell with the command typed, not run (only commands from a fixed list)
  await page.goto('/terminal?type=pacman-syu')
  // after a reload the unlock may be asked for again before the shell opens
  await expect(page.getByRole('dialog', { name: 'Aktionen entsperren' }).or(page.getByTestId('terminal-view').filter({ visible: true }))).toBeVisible()
  await unlockIfAsked(page)
  await expect(page).toHaveURL('/terminal')
  const typed = page.getByTestId('terminal-view').filter({ visible: true }).locator('.xterm-rows')
  await expect(typed).toContainText(/\$ (sudo )?pacman -Syu/)
  await expect(typed).not.toContainText('demo only')
  const before = await tabs.getByRole('tab').count()
  await page.goto('/terminal?type=rm%20-rf')
  await expect(page.getByText('Keine offene Sitzung.').or(tabs.getByRole('tab').first())).toBeVisible()
  await page.waitForTimeout(500)
  await expect(tabs.getByRole('tab')).toHaveCount(before)

  // switched off again: open sessions end
  await page.getByRole('button', { name: 'Einstellungen …' }).click()
  const dialog = page.getByRole('dialog', { name: 'Terminal im Browser' })
  await dialog.getByLabel('Terminal einschalten').uncheck()
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('status')).toContainText('Terminal ausgeschaltet')
  await expect(page.getByRole('region', { name: 'Terminal im Browser' })).toBeVisible()
})
