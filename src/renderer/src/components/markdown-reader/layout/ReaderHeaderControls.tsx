import { Columns3, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { useTranslate } from '@/i18n/use-translate'
import { useShortcutKeyDetails } from '@/lib/keyboard/useShortcutLabel'
import { READER_FIND_EVENT } from '../reader-session'
import { READING_WIDTHS } from './reading-layout'
import { updateReaderPreferences, useReaderPreferences } from './reader-preferences'
import { READER_PILL_ITEM } from './reader-pill'
import { setReadingWidth, useReadingWidthNames } from './reading-width-names'
import './reader-header.css'

/** How wide the text is, and the panels beside it. They stay where they are in a view that has neither. */
export function ReaderHeaderControls({ disabled }: { disabled: boolean }): React.JSX.Element {
  const t = useTranslate()
  const { width, isFocused } = useReaderPreferences()
  const shortcut = useShortcutKeyDetails('editor.markdownSidePanels')
  const widths = useReadingWidthNames()
  const panels = isFocused
    ? t('markdownReader.showPanels', 'Show side panels')
    : t('markdownReader.hidePanels', 'Hide side panels')
  return (
    <>
      <ToggleGroup
        type="single"
        size="sm"
        variant="segmented-pill"
        className="markdown-reader-widths"
        aria-label={t('markdownReader.width.label', 'Text width')}
        value={width}
        disabled={disabled}
        onValueChange={setReadingWidth}
      >
        {READING_WIDTHS.map((value) => (
          <Tooltip key={value}>
            <TooltipTrigger asChild>
              <ToggleGroupItem value={value} className={READER_PILL_ITEM}>
                {widths[value][0]}
              </ToggleGroupItem>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={4}>
              {widths[value][1]}
            </TooltipContent>
          </Tooltip>
        ))}
      </ToggleGroup>
      <Button
        variant="ghost"
        size="icon-xs"
        disabled={disabled}
        aria-label={t('markdownReader.find', 'Find in this document')}
        title={t('markdownReader.find', 'Find in this document')}
        onClick={(event) =>
          event.currentTarget
            .closest('.editor-header')
            ?.parentElement?.querySelector('.markdown-reader')
            ?.dispatchEvent(new Event(READER_FIND_EVENT))
        }
      >
        <Search />
      </Button>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={disabled}
            aria-label={panels}
            aria-pressed={!isFocused}
            onClick={() => updateReaderPreferences({ isFocused: !isFocused })}
          >
            <Columns3 />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4}>
          {panels}
          {shortcut.keys.length > 0 ? (
            <ShortcutKeyCombo
              keys={shortcut.keys}
              doubleTap={shortcut.doubleTap}
              className="ml-1.5"
            />
          ) : null}
        </TooltipContent>
      </Tooltip>
    </>
  )
}
