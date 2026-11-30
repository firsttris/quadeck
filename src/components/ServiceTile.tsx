import { useState } from 'react'
import { pickMsg } from '~/i18n'
import { m } from '~/paraglide/messages'
import type { IconSize } from '~/shared/layout'
import type { Service } from '~/shared/types'
import { Glyph } from './Glyph'
import { Dot, healthTone } from './Status'

/** Icon and image per icon size. The icon is the tile: no box around it until hover. */
const SIZES: Record<IconSize, { box: string; px: number; glyph: number }> = {
  sm: { box: 'size-10 rounded-[11px]', px: 24, glyph: 20 },
  md: { box: 'size-[52px] rounded-[14px]', px: 32, glyph: 26 },
  lg: { box: 'size-16 rounded-[17px]', px: 40, glyph: 32 },
}

export function ServiceIcon({ s, size = 'md' }: { s: Service; size?: IconSize }) {
  const src = s.icon.kind === 'dash' ? `/api/icons/${s.icon.slug}` : s.icon.kind === 'favicon' ? `/api/favicon/${encodeURIComponent(s.icon.key)}` : undefined
  // Remembers which source failed, so a newly picked icon is tried again (a plain flag kept the
  // fallback glyph until reload once the automatic favicon had failed).
  const [failedSrc, setFailedSrc] = useState<string>()
  const failed = !!src && failedSrc === src
  const z = SIZES[size]
  const style = { color: s.color, background: `${s.color}26`, boxShadow: `inset 0 0 0 1px ${s.color}38` }
  return (
    <span className={`flex shrink-0 items-center justify-center ${z.box}`} style={style} data-icon={s.icon.kind === 'dash' ? s.icon.slug : undefined} data-size={size}>
      {src && !failed ? (
        <img
          src={src}
          alt=""
          width={z.px}
          height={z.px}
          className="object-contain"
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
 * An app: its icon, the name below, the address small. A problem shows as a dot on the icon with
 * its reason; a healthy app has no dot. In edit mode the tile is not a link, so dragging it never
 * opens the app.
 */
export function ServiceTile({ s, size = 'md', onDelete, onEdit, editing }: { s: Service; size?: IconSize; onDelete?: () => void; onEdit?: () => void; editing?: boolean }) {
  const problem = s.health === 'warn' || s.health === 'bad'
  const body = (
    <>
      <span className="relative">
        <ServiceIcon s={s} size={size} />
        {problem ? (
          <span className="absolute -right-1 -bottom-1 rounded-full border-2 border-panel" title={healthText(s)}>
            <Dot tone={healthTone(s.health)} label={healthText(s)} />
          </span>
        ) : (
          <span className="sr-only">{healthText(s)}</span>
        )}
      </span>
      <span className="max-w-full truncate text-[13px] font-medium text-fg">{s.name}</span>
      <span className="-mt-1 max-w-full truncate text-[11px] text-muted">{s.host}</span>
    </>
  )
  return (
    <div className="group relative h-full">
      {editing ? (
        <div
          className="apptile h-full cursor-grab select-none"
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
        <a href={s.url} target="_blank" rel="noopener noreferrer" className="apptile h-full" data-testid="service-tile" title={`${s.name} · ${s.url}`}>
          {body}
        </a>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          aria-label={m.overview_tile_removeLink({ name: s.name })}
          className="no-drag absolute top-1 right-1 hidden size-7 items-center justify-center rounded-md border border-rim bg-surface text-muted group-focus-within:flex group-hover:flex hover:text-bad-fg"
        >
          <Glyph name="trash" size={14} />
        </button>
      )}
    </div>
  )
}
