/** What passes between an html-box page and the app. Every message carries its page's channel. */

/** Frames keep their own names; this one marks the page's in Electron's frame list. */
export const HTML_BOX_FRAME_NAME = 'orca-html-box'
export const HTML_BOX_MAX_HEIGHT = 30_000
/** Characters all html-box pages may keep between them; browsers allow one origin about 5 million. */
export const HTML_BOX_STORAGE_LIMIT = 1_000_000

export type HtmlBoxStorage = Record<string, string>

/** A key set to a value, removed when the value is null; a null key clears everything. */
export type HtmlBoxStorageChange = { key: string | null; value: string | null }

export type HtmlBoxSnapshot = { html: string; width: number; height: number }

export type HtmlBoxGuestMessage =
  | { kind: 'ready' }
  | { kind: 'height'; height: number }
  | { kind: 'open-link'; url: string }
  | ({ kind: 'store' } & HtmlBoxStorageChange)
  /** The mouse came over the page, or went. */
  | { kind: 'pointer'; over: boolean }
  | { kind: 'gesture'; input: 'touch' | 'press' }
  | { kind: 'gesture'; input: 'wheel'; deltaY: number }
  | { kind: 'escape' }
  | { kind: 'fetch'; id: number; url: string }
  | { kind: 'snapshot'; id: number; page: HtmlBoxSnapshot | null }

export type HtmlBoxHostMessage =
  /** Answered with `ready` while the page is still the one in the frame. */
  | { kind: 'ping' }
  | { kind: 'theme'; css: string; dark: boolean }
  | ({ kind: 'stored' } & HtmlBoxStorageChange)
  /** The frame now fills the window, or is back in the document. */
  | { kind: 'filling'; on: boolean }
  | { kind: 'snapshot'; id: number; css: string }
  | { kind: 'fetched'; id: number; body: ArrayBuffer | null; type: string }

export function htmlBoxHostMessage(
  channel: string,
  message: HtmlBoxHostMessage
): HtmlBoxHostMessage & { orcaHtmlBox: string } {
  return { orcaHtmlBox: channel, ...message }
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

function readWebUrl(value: unknown): string | null {
  try {
    const url = typeof value === 'string' ? new URL(value) : null
    return url && /^https?:$/.test(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

function readSnapshot(data: Record<string, unknown>): HtmlBoxSnapshot | null {
  const { html, width, height } = data
  return typeof html === 'string' && isFiniteNumber(width) && isFiniteNumber(height)
    ? { html, width, height }
    : null
}

/** A message from the page on `channel`, or null for anything else. */
export function readHtmlBoxGuestMessage(
  message: unknown,
  channel: string
): HtmlBoxGuestMessage | null {
  if (typeof message !== 'object' || message === null) {
    return null
  }
  const data: Record<string, unknown> = { ...message }
  if (data.orcaHtmlBox !== channel) {
    return null
  }
  switch (data.kind) {
    case 'ready':
    case 'escape':
      return { kind: data.kind }
    case 'height':
      return isFiniteNumber(data.height) && data.height > 0
        ? { kind: 'height', height: Math.min(Math.round(data.height), HTML_BOX_MAX_HEIGHT) }
        : null
    case 'open-link': {
      const url = readWebUrl(data.url)
      return url ? { kind: 'open-link', url } : null
    }
    case 'store': {
      const { key, value } = data
      return (key === null || typeof key === 'string') &&
        (value === null || typeof value === 'string')
        ? { kind: 'store', key, value }
        : null
    }
    case 'pointer':
      return typeof data.over === 'boolean' ? { kind: 'pointer', over: data.over } : null
    case 'gesture':
      if (data.input === 'touch' || data.input === 'press') {
        return { kind: 'gesture', input: data.input }
      }
      return data.input === 'wheel' && isFiniteNumber(data.deltaY)
        ? { kind: 'gesture', input: 'wheel', deltaY: data.deltaY }
        : null
    case 'fetch': {
      const url = readWebUrl(data.url)
      return url && isFiniteNumber(data.id) ? { kind: 'fetch', id: data.id, url } : null
    }
    case 'snapshot':
      return isFiniteNumber(data.id)
        ? { kind: 'snapshot', id: data.id, page: readSnapshot(data) }
        : null
    default:
      return null
  }
}
