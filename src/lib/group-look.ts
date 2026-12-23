// Whether the groups of the start page have a pane behind them: per browser, like the wallpaper it
// is in front of. styles.css decides by the data attribute on <html>.

import { browserChoice } from './browser-choice'

export const GROUP_LOOKS = ['glass', 'none'] as const
export type GroupLook = (typeof GROUP_LOOKS)[number]

const choice = browserChoice({ key: 'quadeck-groups', attribute: 'groups', values: GROUP_LOOKS, fallback: 'glass' })

export const GROUP_LOOK_INIT_SCRIPT = choice.initScript
export const setGroupLook = choice.set
export const useGroupLook = choice.use
