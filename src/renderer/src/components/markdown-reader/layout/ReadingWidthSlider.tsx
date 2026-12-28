import { useState } from 'react'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Slider } from '@/components/ui/slider'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { readerFontSize, readingWidthRange } from './reading-layout'
import { useReaderPreferences } from './reader-preferences'
import { setReadingWidth } from './reading-width-names'

const STEP_BY_KEY: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 }

/** Any width between the narrow and the wide one, below those in their menu, which stays open. */
export function ReadingWidthSlider({
  getReader
}: {
  /** The reader the menu is of. */
  getReader: () => Element | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const { width, textSize } = useReaderPreferences()
  const [opened] = useState(() => {
    const reader = getReader()
    return {
      pane: reader?.clientWidth ?? 0,
      size: reader
        ? Number.parseFloat(getComputedStyle(reader).getPropertyValue('--reader-size'))
        : 0
    }
  })
  const fontSize = readerFontSize(textSize, useAppStoreKey('editorFontZoomLevel'))
  const range = opened.pane > 0 ? readingWidthRange(width, { ...opened, fontSize }) : null
  if (!range) {
    return null
  }
  const { least, most, now } = range
  const label = t('markdownReader.width.any', 'Any width')
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        aria-label={`${label} ${now}%`}
        onSelect={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          const step = STEP_BY_KEY[event.key]
          if (step === undefined) {
            return
          }
          // The left arrow would close a submenu.
          event.stopPropagation()
          if (event.target === event.currentTarget) {
            event.preventDefault()
            setReadingWidth(Math.min(most, Math.max(least, now + step)))
          }
        }}
      >
        <span className="shrink-0">{label}</span>
        <Slider
          className="mx-1 min-w-28 flex-1"
          min={least}
          max={most}
          value={[now]}
          thumbLabels={[label]}
          thumbValueLabels={[`${now}%`]}
          onValueChange={([next]) => next !== undefined && setReadingWidth(next)}
        />
        <span className="w-8 text-right text-xs text-muted-foreground tabular-nums">{now}%</span>
      </DropdownMenuItem>
    </>
  )
}
