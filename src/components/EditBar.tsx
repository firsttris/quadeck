import { type ReactNode, useState } from 'react'
import { pickMsg } from '~/i18n'
import { setEditMode } from '~/lib/edit-mode'
import { m } from '~/paraglide/messages'
import { ICON_SIZES, type IconSize } from '~/shared/layout'
import type { HiddenService } from '~/shared/types'
import { HiddenServices } from './Apps'
import { BusyButton } from './Busy'
import { Glyph } from './Glyph'
import { GroupLookSelect } from './GroupLookSelect'
import { WallpaperSelect } from './WallpaperSelect'

export const iconSizeLabel = (z: IconSize) => pickMsg({ sm: m.overview_services_iconSmall, md: m.overview_services_iconMedium, lg: m.overview_services_iconLarge }, z)

/** While customizing, above the dock: what can be added, how it looks, and done. The desktop itself does not move for it. */
export function EditBar(props: {
  onWidget: () => void
  onLink: () => void
  iconSize: IconSize
  onIconSize: (z: IconSize) => void
  /** Missing: nothing was arranged by hand, so there are no gaps. */
  onCloseGaps?: () => void
  onReset: () => void
  resetting: boolean
  hidden: HiddenService[]
}) {
  const [view, setView] = useState(false)
  return (
    <section className="editbar glass" aria-label={m.overview_edit_bar()}>
      {view && (
        <div id="edit-view" className="flex flex-col gap-3 border-b border-white/10 px-2 pt-1.5 pb-3">
          <Row label={m.wallpaper_label()}>
            <WallpaperSelect />
          </Row>
          <Row label={m.wallpaper_groups()}>
            <GroupLookSelect />
          </Row>
          <Row label={m.overview_services_iconSize()}>
            <div className="flex gap-1.5" role="radiogroup" aria-label={m.overview_services_iconSize()}>
              {ICON_SIZES.map((z) => (
                <button key={z} type="button" role="radio" aria-checked={props.iconSize === z} className={`seg ${props.iconSize === z ? 'on' : ''}`} onClick={() => props.onIconSize(z)}>
                  {iconSizeLabel(z)}
                </button>
              ))}
            </div>
          </Row>
          {props.hidden.length > 0 && (
            <Row label={m.overview_edit_hiddenServices()}>
              <HiddenServices hidden={props.hidden} />
            </Row>
          )}
          <Row label={m.overview_edit_layout()}>
            <div className="flex flex-wrap gap-1.5">
              {props.onCloseGaps && (
                <button type="button" className="btn sm" onClick={props.onCloseGaps}>
                  {m.overview_services_closeGaps()}
                </button>
              )}
              <BusyButton className="btn sm" busy={props.resetting} busyLabel={m.common_working()} onClick={props.onReset}>
                {m.overview_edit_resetLayout()}
              </BusyButton>
            </div>
          </Row>
        </div>
      )}
      <div className="flex items-center justify-center gap-1.5">
        <Action icon="plus" label={m.widgets_catalog_open()} short={m.overview_edit_widget()} onClick={props.onWidget} />
        <Action icon="globe" label={m.overview_services_addLink()} short={m.overview_edit_link()} onClick={props.onLink} />
        <Action icon="image" label={m.overview_edit_view()} short={m.overview_edit_view()} onClick={() => setView(!view)} expanded={view} />
        <button type="button" className="btn sm primary" onClick={() => setEditMode(false)}>
          <Glyph name="check" size={14} strokeWidth={2} />
          {m.overview_edit_done()}
        </button>
      </div>
    </section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span className="w-[92px] text-[12px] text-subtle max-sm:w-full">{label}</span>
      {children}
    </div>
  )
}

function Action({ icon, label, short, onClick, expanded }: { icon: 'plus' | 'globe' | 'image'; label: string; short: string; onClick: () => void; expanded?: boolean }) {
  return (
    <button
      type="button"
      className={`btn sm ghost ${expanded ? 'on' : ''}`}
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      aria-controls={expanded ? 'edit-view' : undefined}
      onClick={onClick}
    >
      <Glyph name={icon} size={15} strokeWidth={2} />
      {short}
    </button>
  )
}
