import type { ReactNode } from 'react'
import { ChevronDown, Columns3, Moon, Search, Sun, type LucideIcon } from 'lucide-react'
import {
  READING_WIDTHS,
  type ReadingWidth
} from '@/components/markdown-reader/layout/reading-layout'
import { useReadingWidthNames } from '@/components/markdown-reader/layout/reading-width-names'
import { useTranslate } from '@/i18n/use-translate'
import { ShareMenu } from './ShareMenu'
import { shareShortcut } from './share-shortcut'
import { toggleShareTheme, useShareThemeIsDark } from './share-theme'

/** At the top of the window all the time; the text goes below it. */
export function ShareTitleBar({
  title,
  isTitleAway,
  place,
  computer,
  arePanelsShown,
  width,
  menu,
  findBar,
  onFind,
  onTogglePanels,
  onWidth
}: {
  title: string
  /** The large title is gone, so a small one is here. */
  isTitleAway: boolean
  /** The folder of the documents that are read together. */
  place: string
  computer: string
  arePanelsShown: boolean
  width: ReadingWidth
  menu: ReactNode
  /** In the place of the buttons while something is looked for. */
  findBar: ReactNode
  onFind: () => void
  /** Undefined when neither side has room. */
  onTogglePanels: (() => void) | undefined
  /** Undefined when all widths are the same here. */
  onWidth: ((width: ReadingWidth) => void) | undefined
}): React.JSX.Element {
  const t = useTranslate()
  const names = useReadingWidthNames()
  const isDark = useShareThemeIsDark()
  const from = t('markdownReader.page.from', 'shared from {{computer}}', { computer })
  const theme = isDark
    ? t('markdownReader.page.light', 'Light')
    : t('markdownReader.page.dark', 'Dark')
  const panels = arePanelsShown
    ? t('markdownReader.hidePanels', 'Hide side panels')
    : t('markdownReader.showPanels', 'Show side panels')
  return (
    <header className="share-title-bar" data-scrolled={isTitleAway || undefined}>
      <p className="share-origin" title={place ? `${place} · ${from}` : from}>
        {place ? `${place} · ${from}` : from}
      </p>
      <div className="share-small-title" aria-hidden>
        {title}
      </div>
      {findBar ?? (
        <div className="share-tools">
          {onWidth ? (
            <ShareMenu
              label={t('markdownReader.width.label', 'Text width')}
              className="share-tool"
              trigger={
                <>
                  {names[width][0]}
                  <ChevronDown aria-hidden />
                </>
              }
              groups={[
                READING_WIDTHS.map((value) => ({
                  label: names[value][0],
                  hint: names[value][1],
                  isChosen: value === width,
                  onSelect: () => onWidth(value)
                }))
              ]}
            />
          ) : null}
          <ShareTool
            icon={Search}
            label={t('markdownReader.search', 'Search')}
            keys={shareShortcut('F')}
            onPress={onFind}
          />
          <ShareTool
            icon={Columns3}
            label={
              onTogglePanels
                ? panels
                : t('markdownReader.page.noRoom', 'The window has no room beside the text')
            }
            keys={onTogglePanels ? shareShortcut('\\') : undefined}
            onPress={onTogglePanels}
          />
          <ShareTool icon={isDark ? Sun : Moon} label={theme} onPress={toggleShareTheme} />
          {menu}
        </div>
      )}
    </header>
  )
}

/** Its name is in a tip. Without `onPress` it says why it does nothing. */
function ShareTool({
  icon: Icon,
  label,
  keys,
  onPress
}: {
  icon: LucideIcon
  label: string
  keys?: string
  onPress: (() => void) | undefined
}): React.JSX.Element {
  return (
    <button
      type="button"
      className="share-tool"
      aria-label={label}
      aria-disabled={!onPress}
      data-tip={keys ? `${label}  ${keys}` : label}
      onClick={onPress}
    >
      <Icon aria-hidden />
    </button>
  )
}
