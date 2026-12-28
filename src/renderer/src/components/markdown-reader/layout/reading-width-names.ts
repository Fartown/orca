import { useTranslate } from '@/i18n/use-translate'
import { READING_WIDTHS, type ReadingWidth } from './reading-layout'
import { getReaderPreferences, updateReaderPreferences } from './reader-preferences'

export function useReadingWidthNames(): Record<ReadingWidth, [name: string, hint: string]> {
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

export function setReadingWidth(next: string): void {
  const width = READING_WIDTHS.find((known) => known === next)
  if (width) {
    const { nav, notes } = getReaderPreferences()
    // The text gets its width first; what the reader opened is arranged again around it.
    updateReaderPreferences({
      width,
      ...(nav === 'open' ? { nav: 'auto' } : {}),
      ...(notes === 'open' ? { notes: 'auto' } : {})
    })
  }
}
