// docs/ as a website at https://firsttris.github.io/quadeck/; most of it comes from
// @speicherstadt/docs (Speicherstadt/bausteine). .github/workflows/docs.yml publishes it.
import { docsConfig } from '@speicherstadt/docs'
import { defineConfig } from 'astro/config'
import { footer } from './src/footer.ts'
import { nav } from './src/nav.ts'
import { DESCRIPTION, LANGUAGES, RELEASE, REPO, SITE, structuredData } from './src/site.ts'

// The preview picture of a shared link (docs/social-preview.png, scripts/screenshots.mjs)
const preview = [
  ['property', 'og:image:width', '1280'],
  ['property', 'og:image:height', '640'],
  ['property', 'og:image:alt', 'Quadeck: self-hosted web UI for Podman Quadlets and systemd, next to its start page with apps and live widgets'],
] as const

export default defineConfig(
  docsConfig({
    site: SITE,
    title: 'Quadeck',
    description: DESCRIPTION,
    languages: LANGUAGES,
    // The teal of the app's default theme (src/styles.css); as text 4.8:1 on white, 10:1 on black
    accent: { light: '#2f7f74', dark: '#7cc4b8', button: true },
    repo: REPO,
    nav,
    // The pages use the anchors pymdownx.slugs made (same as GitHub's)
    anchors: 'unicode',
    // The tour through the app moved to the start page and apps page
    movedAnchors: { overview: { 'which-page-does-what': 'dashboard#desktop-dock-and-windows' } },
    footer,
    // What the old site served from docs/; banner.png and .svg (README only) stay out
    files: ['screenshot-*.png', 'social-preview.png', 'assets/icon.svg'],
    pictures: 'screenshot-*.png',
    previewImage: 'social-preview.png',
    structuredData,
    starlight: {
      logo: { src: '../docs/assets/icon.svg' },
      social: [
        { icon: 'github', label: 'Source on GitHub', href: REPO },
        { icon: 'download', label: 'Latest release', href: RELEASE },
      ],
      head: preview.map(([key, name, content]) => ({ tag: 'meta', attrs: { [key]: name, content } })),
      customCss: ['./src/styles/start.css'],
    },
  }),
)
