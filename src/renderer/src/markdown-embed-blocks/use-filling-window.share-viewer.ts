import type * as AppWindow from './use-filling-window'

const NO_BUTTONS = { start: false, end: false }

/** A browser keeps its own buttons outside the page. */
export const useWindowButtons: typeof AppWindow.useWindowButtons = () => NO_BUTTONS

/** A shared page has no tabs or panes behind a block that fills it. */
export const useFillingWindow: typeof AppWindow.useFillingWindow = () => undefined
