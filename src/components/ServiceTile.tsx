import { useState } from 'react'
import { pickMsg } from '~/i18n'
import { m } from '~/paraglide/messages'
import type { IconSize } from '~/shared/layout'
import type { Service } from '~/shared/types'
import { Glyph } from './Glyph'
import { Dot, healthTone } from './Status'

/** Icon and image per icon size. The icon is the tile: no box around it until hover. */
const SIZES: Record<IconSize | 'mini', { box: string; px: number; glyph: number }> = {
  mini: { box: 'size-full rounded-[28%]', px: 16, glyph: 13 },
  sm: { box: 'size-12 rounded-[13px]', px: 28, glyph: 23 },
  md: { box: 'size-16 rounded-[17px]', px: 40, glyph: 30 },
  lg: { box: 'size-20 rounded-[21px]', px: 50, glyph: 38 },
}

/** The × sits on the corner of the icon, not of the tile, which can be much wider. */
const CORNER: Record<IconSize, string> = { sm: 'left-[calc(50%+12px)]', md: 'left-[calc(50%+20px)]', lg: 'left-[calc(50%+28px)]' }

export function ServiceIcon({ s, size = 'md' }: { s: Service; size?: IconSize | 'mini' }) {
  const src = s.icon.kind === 'dash' ? `/api/icons/${s.icon.slug}` : s.icon.kind === 'favicon' ? `/api/favicon/${encodeURIComponent(s.icon.key)}` : undefined
  // Remembers which source failed, so a newly picked icon is tried again (a plain flag kept the
  // fallback glyph until reload once the automatic favicon had failed).
  const [failedSrc, setFailedSrc] = useState<string>()
  const failed = !!src && failedSrc === src
  const z = SIZES[size]
  // a dark tile with a hint of the app's color, the same on any wallpaper
  const style = { color: s.color, background: `linear-gradient(${s.color}2e, ${s.color}14), var(--color-panel)`, boxShadow: `inset 0 0 0 1px ${s.color}45, 0 6px 16px rgb(0 0 0 / 0.35)` }
  return (
    <span className={`flex shrink-0 items-center justify-center ${z.box}`} style={style} data-icon={s.icon.kind === 'dash' ? s.icon.slug : undefined} data-size={size}>
      {src && !failed ? (
        <img
          src={src}
          alt=""
          width={z.px}
          height={z.px}
          // the light edge keeps black logos visible on the dark tile
          className="object-contain drop-shadow-[0_0_1.5px_rgb(255_255_255/0.75)]"
          style={{ width: z.px, height: z.px }}
          onError={() => setFailedSrc(src)}
          // The image may already have failed before hydration attached onError.
          ref={(img) => {
            if (img?.complete && img.naturalWidth === 0) setFailedSrc(src)
          }}
        />
      ) : (
        <Glyph name={s.icon.kind === 'glyph' ? s.icon.glyph : s.iconFallback} size={z.glyph} />
      )}
    </span>
  )
}

const healthText = (s: Service) =>
  `${pickMsg({ ok: m.overview_tile_health_ok, warn: m.overview_tile_health_warn, bad: m.overview_tile_health_bad, unknown: m.overview_tile_health_unknown }, s.health)}${s.healthNote ? ` – ${s.healthNote}` : ''}`

/**
 * An app: its icon and the name below (in full on hover when it is cut off). A problem
 * shows as a dot on the icon with its reason; a healthy app has no dot. In edit mode the tile is
 * not a link, so dragging it never opens the app, and has a × (`onRemove`: hide it, or delete a
 * link). `handle`: the whole tile moves its block (an app on its own).
 */
export function ServiceTile({ s, size = 'md', onRemove, onEdit, editing, handle }: { s: Service; size?: IconSize; onRemove?: () => void; onEdit?: () => void; editing?: boolean; handle?: boolean }) {
  const problem = s.health === 'warn' || s.health === 'bad'
  const body = (
    <>
      <span className="relative">
        <ServiceIcon s={s} size={size} />
        {problem ? (
          <span className="absolute -right-1 -bottom-1 flex rounded-full border-2 border-panel" title={healthText(s)}>
            <Dot tone={healthTone(s.health)} label={healthText(s)} />
          </span>
        ) : (
          <span className="sr-only">{healthText(s)}</span>
        )}
      </span>
      <span
        className="on-wallpaper max-w-full truncate text-[12px] font-medium"
        onPointerEnter={(e) => {
          const el = e.currentTarget
          if (el.scrollWidth > el.clientWidth) el.title = s.name
          else el.removeAttribute('title')
        }}
      >
        {s.name}
      </span>
    </>
  )
  return (
    <div className="relative h-full" data-app={s.key}>
      {editing ? (
        <div
          className={`apptile h-full cursor-grab ${handle ? 'card-handle' : ''}`}
          data-testid="service-tile"
          role="button"
          tabIndex={0}
          aria-label={m.overview_tile_edit({ name: s.name })}
          onClick={onEdit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onEdit?.()
            }
          }}
        >
          {body}
        </div>
      ) : (
        <a href={s.url} target="_blank" rel="noopener noreferrer" className="apptile h-full" data-testid="service-tile">
          {body}
        </a>
      )}
      {editing && onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={s.manualId !== undefined ? m.overview_tile_removeLink({ name: s.name }) : m.overview_tile_hide({ name: s.name })}
          className={`editx no-drag absolute -top-1 ${CORNER[size]}`}
        >
          <Glyph name="close" size={12} strokeWidth={2.4} />
        </button>
      )}
    </div>
  )
}
