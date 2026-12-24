import { expect, test } from '@playwright/test'

// Quadeck's own certificate, accepted here the way a person clicks through the browser's warning.
test.use({ ignoreHTTPSErrors: true })

test('the app answers over HTTPS with a session of its own', async ({ page, context }) => {
  await page.goto('https://127.0.0.1:8485/login')
  await expect(page.getByTestId('insecure-hint')).toHaveCount(0)
  await page.getByLabel('Passwort').fill('e2e-password-123')
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click()
  await expect(page.getByRole('img', { name: 'live verbunden' })).toBeVisible()
  expect((await context.cookies()).find((c) => c.name === 'qd_session_s')).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Strict' })
})
