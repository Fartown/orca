const isMac = /mac|iphone|ipad/i.test(navigator.userAgent)

/** As this computer writes it: ⌘K, or Ctrl+K. */
export const shareShortcut = (key: string, isShifted = false): string =>
  isMac ? `${isShifted ? '⇧' : ''}⌘${key}` : `Ctrl+${isShifted ? 'Shift+' : ''}${key}`

/** What is written on the key, in every language. */
export const ESCAPE_KEY = 'Esc'
