import { expect, type Page, test } from '@playwright/test'

// Demo plugins: fixtures/demo/plugins (USV reads a file, Pi-hole asks an address that is not there).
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

test('plugins: off until switched on with the unlock, then a widget on the start page with its values', async ({ page, request }) => {
  // nothing without a session, nothing from a plugin that is off
  expect((await request.get('/api/plugins')).status()).toBe(401)
  await login(page)
  expect((await page.request.get('/api/plugins/data?plugin=ups&widget=status')).status()).toBe(404)

  await page.goto('/settings?tab=plugins')
  const ups = page.getByTestId('plugin').filter({ hasText: 'USV' })
  await expect(ups).toContainText('liest status.json im Plugin-Ordner')
  await expect(page.getByTestId('plugin').filter({ hasText: 'Pi-hole' })).toContainText('fragt pihole.lan ab')
  const toggle = ups.getByRole('switch', { name: 'USV einschalten' })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await unlockIfAsked(page)
  await expect(page.getByRole('status')).toContainText('USV ist an')
  await expect(toggle).toBeChecked()

  await page.goto('/')
  await page.getByRole('button', { name: 'Anpassen', exact: true }).click()
  await page.getByRole('button', { name: 'Widget hinzufügen' }).first().click()
  await page.getByRole('dialog', { name: 'Widget hinzufügen' }).getByRole('button', { name: 'Plugin hinzufügen', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Plugin einstellen' })
  await expect(settings.getByLabel('Widget')).toHaveValue('ups/status')
  await settings.getByRole('button', { name: 'Speichern' }).click()
  await page.getByRole('banner').getByRole('button', { name: 'Fertig' }).click()

  const widget = page.getByTestId('plugin-widget')
  await expect(widget).toContainText('Netzbetrieb')
  await expect(widget).toContainText('100 %')
  await expect(widget).toContainText('41 min')
  await expect(widget.getByRole('meter', { name: 'Last' })).toHaveAttribute('aria-valuenow', '23')

  // off again: the widget says why it has nothing
  await page.goto('/settings?tab=plugins')
  await page.getByRole('switch', { name: 'USV einschalten' }).click()
  await expect(page.getByRole('status')).toContainText('USV ist aus')
  await page.goto('/')
  await expect(page.getByTestId('plugin-widget')).toContainText('Das Plugin ist ausgeschaltet')
})
