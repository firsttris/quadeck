import type { Footer } from '@speicherstadt/docs'
import { RELEASE, REPO } from './site.ts'

export const footer: Footer = {
  claim: {
    en: 'A desktop for your Podman home server.',
    de: 'Ein Desktop für deinen Podman-Heimserver.',
  },
  columns: [
    {
      title: { en: 'Project', de: 'Projekt' },
      links: [
        { label: { en: 'Source on GitHub', de: 'Quellcode auf GitHub' }, href: REPO },
        { label: { en: 'Latest release', de: 'Neueste Version' }, href: RELEASE },
      ],
    },
  ],
  legal: {
    text: { en: 'AGPL-3.0 · © Tristan Teufel and contributors', de: 'AGPL-3.0 · © Tristan Teufel und Mitwirkende' },
    links: [],
  },
}
