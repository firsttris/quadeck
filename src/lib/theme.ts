// Color theme: the accent color and the tint of the surfaces, per browser. The status colors (ok,
// warning, error) stay the same in every dark theme. The palettes are in styles.css; the default has
// no attribute rules.

import { browserChoice } from './browser-choice'

export const THEMES = ['quadeck', 'nord', 'ocean', 'amethyst', 'copper', 'light'] as const
export type Theme = (typeof THEMES)[number]

/** Accent and background of each theme, for the swatches (same values as in styles.css). */
export const THEME_SWATCH: Record<Theme, { accent: string; bg: string }> = {
  quadeck: { accent: '#7cc4b8', bg: '#141a22' },
  nord: { accent: '#88c0d0', bg: '#1c2330' },
  ocean: { accent: '#6f9bff', bg: '#0c1931' },
  amethyst: { accent: '#b4a0ff', bg: '#1b1627' },
  copper: { accent: '#e39b6f', bg: '#1f1812' },
  light: { accent: '#0f766e', bg: '#ffffff' },
}

/** --color-bg of the default theme: the browser bar and the installed app's splash (public/manifest.webmanifest uses the same). */
export const APP_BACKGROUND = '#0b0f14'

const choice = browserChoice({ key: 'quadeck-theme', attribute: 'theme', values: THEMES, fallback: 'quadeck' })

export const isTheme = choice.is
export const resolveTheme = choice.resolve
export const THEME_INIT_SCRIPT = choice.initScript
export const setTheme = choice.set
export const useTheme = choice.use
