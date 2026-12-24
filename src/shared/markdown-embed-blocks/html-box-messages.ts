import type { HtmlBoxDatabaseChange, HtmlBoxKeptDatabase } from './html-box-databases'

/** What passes between an html-box page and the app. Every message carries its page's channel. */

/** Frames keep their own names; this one marks the page's in Electron's frame list. */
export const HTML_BOX_FRAME_NAME = 'orca-html-box'
export const HTML_BOX_MAX_HEIGHT = 30_000
/** Characters all html-box pages may keep between them; browsers allow one origin about 5 million. */
export const HTML_BOX_STORAGE_LIMIT = 1_000_000
/** Every html-box page on a device reads and writes the same keys, as pages of one site do. */
export const HTML_BOX_STORAGE_PREFIX = 'orca.htmlBox/'

export type HtmlBoxStorage = Record<string, string>

/** A key set to a value, removed when the value is null; a null key clears everything. */
export type HtmlBoxStorageChange = { key: string | null; value: string | null }

export type HtmlBoxSnapshot = { html: string; width: number; height: number }

export type HtmlBoxGuestMessage =
  /** The page starts, or starts over. */
  | { kind: 'ready' }
  /** Answers `ping`. */
  | { kind: 'here' }
  /** All of the page is there, and its height has been told if it has one. */
  | { kind: 'loaded' }
  /** Another page takes its place in the frame, be it the same one starting over. */
  | { kind: 'gone' }
  | { kind: 'height'; height: number }
  /** The CSS background that all of the page is on; null when that is what the document is on. */
  | { kind: 'ground'; css: string | null }
  | { kind: 'open-link'; url: string }
  /** The page posts a form, and what answers it will be in the frame instead. */
  | { kind: 'posted' }
  | ({ kind: 'store' } & HtmlBoxStorageChange)
  /** The device had too little room for what the page wanted to write. Has it more by now? */
  | { kind: 'storage-room' }
  /** The mouse came over the page, or went. */
  | { kind: 'pointer'; over: boolean }
  | { kind: 'gesture'; input: 'touch' | 'press' }
  | { kind: 'gesture'; input: 'wheel'; deltaY: number }
  | { kind: 'escape' }
  /** The reader did something in the page, for the first time. */
  | { kind: 'touched' }
  /** Asks for a database as it was kept, or with no name for the list of them. `version` is the one
   *  about to be opened: null for whichever there is, 0 when it is about to be removed. */
  | { kind: 'database-read'; id: number; name: string | null; version: number | null }
  /** Asks to be the only one to write to a database. That ends with a save, or without one. */
  | { kind: 'database-turn'; id: number; name: string }
  | { kind: 'database-save'; id: number; change: unknown }
  | { kind: 'database-let-go'; name: string }
  | { kind: 'database-remove'; id: number; name: string }
  /** What a surface's own script says to its app, which knows how to read it. */
  | { kind: 'extra'; body: unknown }
  | { kind: 'snapshot'; id: number; page: HtmlBoxSnapshot | null }

export type HtmlBoxHostMessage =
  /** Answered while the page is still the one in the frame. */
  | { kind: 'ping' }
  | { kind: 'theme'; css: string; dark: boolean }
  /** What became of some keys, now that the app is through with the page's first `heard` writes. */
  | { kind: 'stored'; heard: number; changes: HtmlBoxStorageChange[] }
  /** Characters all pages may keep between them here; null for no more than they keep now. */
  | { kind: 'storage-room'; room: number | null }
  /** The frame now fills the window, or is back in the document. */
  | { kind: 'filling'; on: boolean }
  /** The page is far from the reader and should stand still, or is back. */
  | { kind: 'rest'; on: boolean }
  /** The page has the focus again that it lost: back to where the reader was writing in it. */
  | { kind: 'refocus' }
  /** Answers everything asked of a database; `error` names the `DOMException` when it failed. */
  | {
      kind: 'database'
      id: number
      kept: HtmlBoxKeptDatabase | { name: string; version: number }[] | null
      /** What was read is about to be upgraded, and so it is the page's turn already. */
      isTurn: boolean
      error: string | null
    }
  /** Another page changed a database this one has open. */
  | { kind: 'database-changed'; change: HtmlBoxDatabaseChange }
  /** The page's copy is of a version that is no more; null when the database was removed. */
  | { kind: 'database-gone'; name: string; version: number | null }
  /** Asks for the page as it stands; a `fresh` one is given time to draw itself in first. */
  | { kind: 'snapshot'; id: number; css: string; fresh: boolean }
  | { kind: 'extra'; body: unknown }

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
    case 'here':
    case 'gone':
    case 'storage-room':
    case 'loaded':
    case 'posted':
    case 'escape':
    case 'touched':
      return { kind: data.kind }
    case 'database-read': {
      const { id, name, version } = data
      return isFiniteNumber(id) &&
        (name === null || typeof name === 'string') &&
        (version === null || isFiniteNumber(version))
        ? { kind: 'database-read', id, name, version }
        : null
    }
    case 'database-save':
      return isFiniteNumber(data.id)
        ? { kind: 'database-save', id: data.id, change: data.change }
        : null
    case 'database-turn':
    case 'database-remove':
      return isFiniteNumber(data.id) && typeof data.name === 'string'
        ? { kind: data.kind, id: data.id, name: data.name }
        : null
    case 'database-let-go':
      return typeof data.name === 'string' ? { kind: 'database-let-go', name: data.name } : null
    case 'height':
      return isFiniteNumber(data.height) && data.height > 0
        ? { kind: 'height', height: Math.min(Math.round(data.height), HTML_BOX_MAX_HEIGHT) }
        : null
    case 'ground':
      return data.css === null || typeof data.css === 'string'
        ? { kind: 'ground', css: data.css }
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
    case 'extra':
      return { kind: 'extra', body: data.body }
    case 'snapshot':
      return isFiniteNumber(data.id)
        ? { kind: 'snapshot', id: data.id, page: readSnapshot(data) }
        : null
    default:
      return null
  }
}
