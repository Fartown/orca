import { useSyncExternalStore } from 'react'
import {
  READING_WIDTHS,
  TEXT_SIZES,
  type PanelChoice,
  type ReadingWidth,
  type TextSize
} from './reading-layout'

export type NavTab = 'contents' | 'files'

export type ReaderPreferences = {
  width: ReadingWidth
  textSize: TextSize
  nav: PanelChoice
  notes: PanelChoice
  navTab: NavTab
  /** Both panels are put away for now; what was chosen for each is kept. */
  isFocused: boolean
}

const STORAGE_KEY = 'orca.markdownReader.preferences'
const DEFAULTS: ReaderPreferences = {
  width: 'medium',
  textSize: 'medium',
  nav: 'auto',
  notes: 'auto',
  navTab: 'contents',
  isFocused: false
}
const PANEL_CHOICES = ['auto', 'open', 'closed'] as const

const oneOf = <T extends string>(values: readonly T[], value: unknown, fallback: T): T =>
  values.find((known) => known === value) ?? fallback

const readWidth = (value: unknown): ReadingWidth =>
  typeof value === 'number' && value > 0 && value <= 100
    ? value
    : oneOf(READING_WIDTHS, value, 'medium')

function readStored(): ReaderPreferences {
  let stored: Partial<Record<keyof ReaderPreferences, unknown>> = {}
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {}
  } catch {
    // Reading does not depend on storage.
  }
  return {
    width: readWidth(stored.width),
    textSize: oneOf(TEXT_SIZES, stored.textSize, DEFAULTS.textSize),
    nav: oneOf(PANEL_CHOICES, stored.nav, DEFAULTS.nav),
    notes: oneOf(PANEL_CHOICES, stored.notes, DEFAULTS.notes),
    navTab: oneOf(['contents', 'files'] as const, stored.navTab, DEFAULTS.navTab),
    isFocused: stored.isFocused === true
  }
}

let current: ReaderPreferences | undefined
const listeners = new Set<() => void>()

export function getReaderPreferences(): ReaderPreferences {
  current ??= readStored()
  return current
}

export function updateReaderPreferences(patch: Partial<ReaderPreferences>): void {
  current = { ...getReaderPreferences(), ...patch }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current))
  } catch {
    // Kept for this window only.
  }
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useReaderPreferences(): ReaderPreferences {
  return useSyncExternalStore(subscribe, getReaderPreferences)
}
