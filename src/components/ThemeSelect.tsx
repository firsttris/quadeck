import { pickMsg } from '~/i18n'
import { setTheme, THEME_SWATCH, THEMES, type Theme, useTheme } from '~/lib/theme'
import { m } from '~/paraglide/messages'

export const themeLabel = (theme: Theme) =>
  pickMsg({ quadeck: m.theme_quadeck, nord: m.theme_nord, ocean: m.theme_ocean, amethyst: m.theme_amethyst, copper: m.theme_copper, light: m.theme_light }, theme)

/** Color theme: one swatch per theme, with its name (Settings › Appearance). */
export function ThemeSelect() {
  const theme = useTheme()
  return (
    <div role="radiogroup" aria-label={m.theme_label()} className="flex flex-wrap gap-2">
      {THEMES.map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={theme === t}
          className={`flex min-h-9 items-center gap-2 rounded-lg border px-2.5 text-[13px] ${theme === t ? 'border-accent text-fg' : 'border-rim-strong text-subtle hover:border-dim hover:text-fg'}`}
          onClick={() => setTheme(t)}
        >
          <span className="grid size-[18px] place-items-center rounded-full border border-rim" style={{ background: THEME_SWATCH[t].bg }} aria-hidden="true">
            <span className="size-2 rounded-full" style={{ background: THEME_SWATCH[t].accent }} />
          </span>
          {themeLabel(t)}
        </button>
      ))}
    </div>
  )
}
