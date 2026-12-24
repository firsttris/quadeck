// Runs after dashboard.spec.ts (password set there).

import { expect, type Page, test } from '@playwright/test'

const PASSWORD = 'e2e-password-123'
const OTHER = 'ein-anderes-passwort'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
}

async function change(page: Page, from: string, to: string) {
  await page.getByRole('button', { name: 'Passwort ändern' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Passwort ändern' })
  await dialog.getByLabel('Aktuelles Passwort').fill(from)
  await dialog.getByLabel('Neues Passwort').fill(to)
  await dialog.getByLabel('Passwort wiederholen').fill(to)
  await dialog.getByRole('button', { name: 'Passwort ändern' }).click()
  return dialog
}

test('sessions are listed and ended; the password is changed in the settings', async ({ page, browser }) => {
  await login(page)
  const second = await (await browser.newContext({ locale: 'de-DE', baseURL: 'http://127.0.0.1:8585' })).newPage()
  await login(second)

  await page.goto('/settings?tab=account')
  await page.getByRole('button', { name: 'Sitzungen anzeigen' }).click()
  const sessions = page.getByRole('dialog', { name: 'Angemeldete Geräte' })
  await expect(sessions.getByTestId('session-row').first()).toContainText('diese Sitzung')
  await expect(sessions.getByTestId('session-row').first()).toContainText('Chrome')
  await sessions.getByRole('button', { name: 'Alle anderen beenden' }).click()
  await expect(sessions.getByTestId('session-row')).toHaveCount(1)
  await sessions.getByRole('button', { name: 'Schließen' }).last().click()
  await second.goto('/')
  await expect(second).toHaveURL('/login')
  await second.context().close()

  const dialog = await change(page, 'falsch', OTHER)
  await expect(dialog.getByRole('alert')).toBeVisible()
  await page.keyboard.press('Escape')
  await change(page, PASSWORD, OTHER)
  await expect(page.getByText('Passwort geändert')).toBeVisible()
  // this session stays; the other specs log in with the usual password
  await page.reload()
  await change(page, OTHER, PASSWORD)
  await expect(page.getByText('Passwort geändert')).toBeVisible()
})

test('the log of changes names what was done, by whom', async ({ page }) => {
  await login(page)
  await page.goto('/settings?tab=changes')
  const rows = page.getByTestId('change-row')
  // every spec logs in and some act; what counts here is one unlock of this test
  await page
    .getByRole('button', { name: /Gesperrt|gesperrt/ })
    .first()
    .click()
  const dialog = page.getByRole('dialog', { name: 'Aktionen entsperren' })
  await dialog.getByLabel('Passwort').fill(PASSWORD)
  await dialog.getByRole('button', { name: 'Entsperren' }).click()
  await expect(dialog).toBeHidden()
  await page.reload()
  await expect(rows.first()).toContainText('Entsperrt')
  await page.getByRole('searchbox', { name: 'Änderungen durchsuchen' }).fill('gibt es nicht')
  await expect(rows).toHaveCount(0)
  await expect(page.getByText('Keine passende Änderung.')).toBeVisible()
})
