import { expect, test } from '@playwright/test'

test('services: search and sorting', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Passwort').fill('e2e-password-123')
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page).toHaveURL('/')
  await page.goto('/units')
  const rows = page.getByTestId('unit-row')
  await expect(page.getByRole('img', { name: 'live verbunden' })).toBeVisible()

  const search = page.getByRole('searchbox', { name: 'Dienste durchsuchen' })
  await search.fill('jellyfin')
  await expect(rows.first()).toContainText('jellyfin')
  await expect(rows.filter({ hasNotText: 'jellyfin' })).toHaveCount(0)
  await search.fill('gibt es nicht')
  await expect(page.getByText('Kein Dienst passt zu „gibt es nicht“')).toBeVisible()
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(page).toHaveURL('/units') // the window stays open

  await page.getByRole('columnheader', { name: 'RAM' }).getByRole('button').click()
  await expect(page.getByRole('columnheader', { name: 'RAM' })).toHaveAttribute('aria-sort', 'descending')
  // the largest first; which one that is depends on what the specs before this one stopped or deleted
  const memory = await rows.locator('td:nth-child(6)').allInnerTexts()
  const mib = memory.filter((t) => /\d/.test(t)).map((t) => Number(t.replace(/[^\d,]/g, '').replace(',', '.')) * (/GiB/.test(t) ? 1024 : /KiB/.test(t) ? 1 / 1024 : 1))
  expect(mib.length).toBeGreaterThan(3)
  expect(mib).toEqual([...mib].sort((a, b) => b - a))
})
