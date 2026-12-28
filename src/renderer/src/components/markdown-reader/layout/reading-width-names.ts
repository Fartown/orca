import { useTranslate } from '@/i18n/use-translate'
import { READING_WIDTHS, type NamedWidth, type ReadingWidth } from './reading-layout'
import { getReaderPreferences, updateReaderPreferences } from './reader-preferences'

export type ReadingWidthNames = Record<NamedWidth, [name: string, hint: string]>

export function useReadingWidthNames(): ReadingWidthNames {
  const t = useTranslate()
  return {
    narrow: [
      t('markdownReader.width.narrow', 'Narrow'),
      t('markdownReader.width.narrowHint', 'About 48 characters a line, for long texts')
    ],
    medium: [
      t('markdownReader.width.medium', 'Medium'),
      t('markdownReader.width.mediumHint', 'About 64 characters a line, more in a large window')
    ],
    wide: [
      t('markdownReader.width.wide', 'Wide'),
      t(
        'markdownReader.width.wideHint',
        'Fills the room between the panels, for wide tables and large images'
      )
    ]
  }
}

/** What the button says that opens the widths. */
export const readingWidthLabel = (width: ReadingWidth, names: ReadingWidthNames): string =>
  typeof width === 'number' ? `${width}%` : names[width][0]

/** The text gets its width first; what the reader opened is arranged again around it. */
export function setReadingWidth(width: ReadingWidth): void {
  const { nav, notes } = getReaderPreferences()
  updateReaderPreferences({
    width,
    ...(nav === 'open' ? { nav: 'auto' } : {}),
    ...(notes === 'open' ? { notes: 'auto' } : {})
  })
}

export function chooseReadingWidth(name: string): void {
  const width = READING_WIDTHS.find((known) => known === name)
  if (width) {
    setReadingWidth(width)
  }
}
