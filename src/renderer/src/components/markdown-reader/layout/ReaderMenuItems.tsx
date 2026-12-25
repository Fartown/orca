import { useState } from 'react'
import { Share2 } from 'lucide-react'
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { READING_WIDTHS, TEXT_SIZES, type TextSize } from './reading-layout'
import { updateReaderPreferences, useReaderPreferences } from './reader-preferences'
import { setReadingWidth, useReadingWidthNames } from './reading-width-names'

/** The share button of the header whose menu is open, when that header has no room for it. */
function hiddenShareButton(): HTMLButtonElement | null {
  const button = document
    .querySelector('[data-editor-actions-trigger][aria-expanded="true"]')
    ?.closest('.editor-header')
    ?.querySelector<HTMLButtonElement>('.markdown-reader-share')
  return button && getComputedStyle(button).visibility === 'hidden' ? button : null
}

/** What a reader has in the menu of its header. */
export function ReaderMenuItems(): React.JSX.Element {
  const t = useTranslate()
  const { width, textSize } = useReaderPreferences()
  const widths = useReadingWidthNames()
  const [share] = useState(hiddenShareButton)
  const sizes: Record<TextSize, string> = {
    small: t('markdownReader.textSize.small', 'Small'),
    medium: t('markdownReader.textSize.medium', 'Medium'),
    large: t('markdownReader.textSize.large', 'Large')
  }
  return (
    <>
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
          <DropdownMenuRadioGroup value={width} onValueChange={setReadingWidth}>
            {READING_WIDTHS.map((value) => (
              <DropdownMenuRadioItem key={value} value={value}>
                {widths[value][0]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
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
