import { useState } from 'react'
import { Share2 } from 'lucide-react'
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { READER_JUMP_EVENT } from '../reader-session'
import { READING_WIDTHS, TEXT_SIZES, type TextSize } from './reading-layout'
import { updateReaderPreferences, useReaderPreferences } from './reader-preferences'
import { chooseReadingWidth, useReadingWidthNames } from './reading-width-names'
import { ReadingWidthSlider } from './ReadingWidthSlider'

/** The share button of the header whose menu is open, when that header has no room for it. */
function hiddenShareButton(): HTMLButtonElement | null {
  const button = document
    .querySelector('[data-editor-actions-trigger][aria-expanded="true"]')
    ?.closest('.editor-header')
    ?.querySelector<HTMLButtonElement>('.markdown-reader-share')
  return button && getComputedStyle(button).visibility === 'hidden' ? button : null
}

const readerOfMenu = (): Element | null =>
  document
    .querySelector('[data-editor-actions-trigger][aria-expanded="true"]')
    ?.closest('.editor-header')
    ?.parentElement?.querySelector('.markdown-reader') ?? null

/** What a reader has in the menu of its header. */
export function ReaderMenuItems(): React.JSX.Element {
  const t = useTranslate()
  const { width, textSize } = useReaderPreferences()
  const widths = useReadingWidthNames()
  const [share] = useState(hiddenShareButton)
  const [reader] = useState(readerOfMenu)
  const jumpShortcut = useShortcutLabel('editor.markdownGoTo')
  const sizes: Record<TextSize, string> = {
    small: t('markdownReader.textSize.small', 'Small'),
    medium: t('markdownReader.textSize.medium', 'Medium'),
    large: t('markdownReader.textSize.large', 'Large')
  }
  return (
    <>
      <DropdownMenuItem
        // Once the menu is gone, so that it does not take the focus from what opens.
        onSelect={() => setTimeout(() => reader?.dispatchEvent(new Event(READER_JUMP_EVENT)))}
      >
        {t('markdownReader.jump.open', 'Go to…')}
        <DropdownMenuShortcut>{jumpShortcut}</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          {t('markdownReader.textSize.label', 'Text size')}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <DropdownMenuRadioGroup value={textSize}>
            {TEXT_SIZES.map((value) => (
              <DropdownMenuRadioItem
                key={value}
                value={value}
                onSelect={() => updateReaderPreferences({ textSize: value })}
              >
                {sizes[value]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          {t('markdownReader.width.label', 'Text width')}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <DropdownMenuRadioGroup value={String(width)} onValueChange={chooseReadingWidth}>
            {READING_WIDTHS.map((value) => (
              <DropdownMenuRadioItem key={value} value={value}>
                {widths[value][0]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <ReadingWidthSlider getReader={() => reader} />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      {share ? (
        <DropdownMenuItem
          // Once the menu is gone, so that it does not take the focus from what opens.
          onSelect={() => setTimeout(() => share.click())}
        >
          <Share2 />
          {t('markdownReader.share', 'Share…')}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuSeparator />
    </>
  )
}
