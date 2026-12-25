import type { ReactNode } from 'react'
import { Columns3, Moon, Search, Sun } from 'lucide-react'
import {
  READING_WIDTHS,
  type ReadingWidth
} from '@/components/markdown-reader/layout/reading-layout'
import { useReadingWidthNames } from '@/components/markdown-reader/layout/reading-width-names'
import { useTranslate } from '@/i18n/use-translate'
import { ShareSegmented } from './ShareSegmented'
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
          <button type="button" className="share-tool" onClick={onFind}>
            <Search aria-hidden />
            {t('markdownReader.page.search', 'Search')}
            <kbd>{shareShortcut('F')}</kbd>
          </button>
          <button
            type="button"
            className="share-tool"
            disabled={!onTogglePanels}
            title={
              onTogglePanels
                ? shareShortcut('\\')
                : t('markdownReader.page.noRoom', 'The window has no room beside the text')
            }
            onClick={onTogglePanels}
          >
            <Columns3 aria-hidden />
            {arePanelsShown
              ? t('markdownReader.hidePanels', 'Hide side panels')
              : t('markdownReader.showPanels', 'Show side panels')}
          </button>
          {onWidth ? (
            <ShareSegmented
              label={t('markdownReader.width.label', 'Text width')}
              isTall
              value={width}
              options={READING_WIDTHS.map((value) => ({
                value,
                label: names[value][0],
                hint: names[value][1]
              }))}
              onChange={onWidth}
            />
          ) : null}
          <button
            type="button"
            className="share-tool is-compact"
            aria-label={theme}
            title={theme}
            onClick={toggleShareTheme}
          >
            {isDark ? <Sun aria-hidden /> : <Moon aria-hidden />}
            <span>{theme}</span>
          </button>
          {menu}
        </div>
      )}
    </header>
  )
}
