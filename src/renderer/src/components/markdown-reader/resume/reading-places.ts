import {
  readFileViewPreference,
  writeFileViewPreference
} from '../../../lib/editor/appearance/file-view-preference-storage'

const STORAGE_KEY = 'orca.markdownReader.places'

/** How far below the top of a section a document was left. */
export type ReadingPlace = { id: string; title: string; offset: number }

export function readReadingPlace(key: string): ReadingPlace | null {
  const value: unknown = readFileViewPreference(STORAGE_KEY, key)
  return typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    'title' in value &&
    typeof value.id === 'string' &&
    typeof value.title === 'string'
    ? {
        id: value.id,
        title: value.title,
        offset: 'offset' in value && typeof value.offset === 'number' ? value.offset : 0
      }
    : null
}

export function writeReadingPlace(key: string, place: ReadingPlace | null): void {
  writeFileViewPreference(STORAGE_KEY, key, place)
}
