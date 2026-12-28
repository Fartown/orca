import { useRef } from 'react'
import { ChevronDown, Columns3, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { useTranslate } from '@/i18n/use-translate'
import { useShortcutKeyDetails } from '@/lib/keyboard/useShortcutLabel'
import { READER_FIND_EVENT, READER_SIDES_EVENT } from '../reader-session'
import { READING_WIDTHS } from './reading-layout'
import { useReaderPreferences } from './reader-preferences'
import { chooseReadingWidth, readingWidthLabel, useReadingWidthNames } from './reading-width-names'
import { ReadingWidthSlider } from './ReadingWidthSlider'
import './reader-header.css'

/** The reader is below the header, in the same part of the window. */
const readerBelow = (button: Element | null): Element | null =>
  button?.closest('.editor-header')?.parentElement?.querySelector('.markdown-reader') ?? null

const tellReader = (button: Element, event: string): void => {
  readerBelow(button)?.dispatchEvent(new Event(event))
}

/** How wide the text is, and the panels beside it. They stay where they are in a view that has neither. */
export function ReaderHeaderControls({ disabled }: { disabled: boolean }): React.JSX.Element {
  const t = useTranslate()
  const { width } = useReaderPreferences()
  const sides = useShortcutKeyDetails('editor.markdownSidePanels')
  const find = useShortcutKeyDetails('editor.find')
  const widths = useReadingWidthNames()
  const widthButton = useRef<HTMLButtonElement>(null)
  const panels = t('markdownReader.shortcuts.sidePanels', 'Toggle Markdown side panels')
  return (
    <>
      <span className="markdown-reader-title" />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={disabled}
            aria-label={t('markdownReader.find', 'Find in this document')}
            onClick={(event) => tellReader(event.currentTarget, READER_FIND_EVENT)}
          >
            <Search />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4}>
          {t('markdownReader.find', 'Find in this document')}
          <Keys shortcut={find} />
        </TooltipContent>
      </Tooltip>
      <div className="markdown-reader-width">
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  ref={widthButton}
                  variant="ghost"
                  size="xs"
                  disabled={disabled}
                  aria-label={t('markdownReader.width.label', 'Text width')}
                >
                  <span className="tabular-nums">{readingWidthLabel(width, widths)}</span>
                  <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={4}>
              {t('markdownReader.width.label', 'Text width')}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup value={String(width)} onValueChange={chooseReadingWidth}>
              {READING_WIDTHS.map((value) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  {widths[value][0]}
                  <span className="text-xs text-muted-foreground">{widths[value][1]}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <ReadingWidthSlider getReader={() => readerBelow(widthButton.current)} />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <span className="markdown-reader-side-slot" />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={disabled}
            aria-label={panels}
            onClick={(event) => tellReader(event.currentTarget, READER_SIDES_EVENT)}
          >
            <Columns3 />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4}>
          {panels}
          <Keys shortcut={sides} />
        </TooltipContent>
      </Tooltip>
    </>
  )
}

function Keys({ shortcut }: { shortcut: ReturnType<typeof useShortcutKeyDetails> }) {
  return shortcut.keys.length > 0 ? (
    <ShortcutKeyCombo keys={shortcut.keys} doubleTap={shortcut.doubleTap} className="ml-1.5" />
  ) : null
}
