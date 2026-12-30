/** What the website says about itself, for astro.config.ts, the content collection and the check. */
export const SITE = 'https://firsttris.github.io/quadeck'
export const REPO = 'https://github.com/firsttris/quadeck'
export const RELEASE = `${REPO}/releases/latest`

export const LANGUAGES = { en: 'English', de: 'Deutsch' }

export const DESCRIPTION = 'Self-hosted web UI for Podman Quadlets and systemd: containers, units, updates, disks, backups, shares, SSH and network of a home server in one place.'

/** https://schema.org/SoftwareApplication on the start page: Quadeck as a free application */
const application = (lang: string, description: string) => ({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'Quadeck',
  url: `${SITE}/${lang === 'en' ? '' : `${lang}/`}`,
  description,
  applicationCategory: 'UtilitiesApplication',
  operatingSystem: 'Linux',
  inLanguage: lang,
  isAccessibleForFree: true,
  license: 'https://www.gnu.org/licenses/agpl-3.0.html',
  downloadUrl: RELEASE,
  installUrl: `${SITE}/installation.html`,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
})

export const structuredData = {
  en: application('en', DESCRIPTION),
  de: application('de', 'Selbst gehostete Weboberfläche für Podman Quadlets und systemd: Container, Units, Updates, Festplatten, Backups, Freigaben, SSH und Netzwerk eines Heimservers an einem Ort.'),
}
