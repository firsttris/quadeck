import { expect, type Page, test } from '@playwright/test'

// A .build Quadlet and a container that runs its image, created from the templates, then rebuilt.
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

/** "New service › Container from a template", a template, a name, saved. */
async function fromTemplate(page: Page, template: string, file: string) {
  await page.goto('/units')
  await page.getByRole('button', { name: 'Neuer Dienst' }).click()
  await page.getByRole('menuitem', { name: 'Container aus Vorlage …' }).click()
  const dialog = page.getByRole('dialog', { name: 'Neue Quadlet-Datei' })
  await dialog.getByLabel('Vorlage').selectOption({ label: template })
  await dialog.getByLabel('Name').fill('tools')
  await dialog.getByRole('button', { name: 'Im Editor öffnen' }).click()
  // the new file stays open (the dialog closing must not drop it from the address)
  await expect(page).toHaveURL(new RegExp(`file=${file.replace('.', '\\.')}`))
  const editor = page.getByRole('region', { name: `Editor ${file}` })
  await editor.getByRole('button', { name: 'Speichern …' }).click()
  await page
    .getByRole('dialog', { name: `${file} speichern?` })
    .getByRole('button', { name: /^Speichern/ })
    .last()
    .click()
  await unlockIfAsked(page)
  await expect(page.getByTestId('quadlet-file').filter({ hasText: file })).toBeVisible()
}

test('own image: a .build and a container from it; the build page shows image, Containerfile and users; rebuild restarts them', async ({ page }) => {
  await login(page)
  await fromTemplate(page, 'Eigenes Image bauen (Containerfile)', 'tools.build')
  await fromTemplate(page, 'Container aus eigenem Image', 'tools.container')

  await page.goto('/units/tools-build')
  const facts = page.getByRole('region', { name: 'Build' })
  await expect(facts).toContainText('localhost/tools:latest')
  await expect(facts).toContainText('/srv/tools/Containerfile')
  await expect(facts.getByRole('link', { name: 'Im Datei-Explorer öffnen' })).toHaveAttribute('href', '/files?path=%2Fsrv%2Ftools')
  await expect(facts.getByRole('link', { name: 'tools', exact: true })).toHaveAttribute('href', '/units/tools')

  // the list has no restart button for a build: it is rebuilt on its page
  await page.goto('/units')
  await expect(page.getByRole('button', { name: 'tools-build.service neu starten' })).toHaveCount(0)
  await page.goto('/units/tools-build')

  await page.getByRole('button', { name: 'Neu bauen' }).click()
  const dialog = page.getByRole('dialog', { name: 'tools-build neu bauen?' })
  await expect(dialog).toContainText('systemctl restart tools-build.service')
  await expect(dialog.getByRole('checkbox', { name: /Danach den Container neu starten/ })).toBeChecked()
  await dialog.getByRole('button', { name: 'Neu bauen' }).click()
  await unlockIfAsked(page)
  // the output is in the log, which opens right away
  await expect(page).toHaveURL('/units/tools-build?tab=log')
  await expect(page.getByRole('status')).toContainText('localhost/tools:latest neu gebaut, neu gestartet: tools')
})
