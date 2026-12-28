import {
  Columns3,
  Compass,
  Copy,
  Download,
  Ellipsis,
  FileCode,
  Moon,
  Printer,
  Sun
} from 'lucide-react'
import {
  READING_WIDTHS,
  TEXT_SIZES,
  type TextSize
} from '@/components/markdown-reader/layout/reading-layout'
import { useReadingWidthNames } from '@/components/markdown-reader/layout/reading-width-names'
import { useTranslate } from '@/i18n/use-translate'
import { copyShareText } from './copy-share-text'
import { toggleShareTheme, useShareThemeIsDark } from './share-theme'
import { downloadText } from './share-comment-export'
import { openAppHttpLink } from '../viewer-app-link-shim'
import { ShareMenu, type ShareMenuItem } from './ShareMenu'
import { ShareSegmented } from './ShareSegmented'
import { ShareWidthSlider } from './ShareWidthSlider'
import type { ShareWidth } from './use-share-panels'
import { shareShortcut } from './share-shortcut'

/** The buttons a wide window has in its bar, when the title needs their room. */
export type FoldedTools = {
  arePanelsShown: boolean
  onTogglePanels: () => void
  width: ShareWidth | undefined
}

export function ShareMoreMenu({
  title,
  fileName,
  markdown,
  isPhone,
  folded,
  textSize,
  onTextSize,
  onJump,
  onPrint
}: {
  title: string
  fileName: string
  markdown: string
  /** Its bar has no room for what is in the bar of a wide window. */
  isPhone: boolean
  folded: FoldedTools | undefined
  textSize: TextSize
  onTextSize: (size: TextSize) => void
  onJump: (() => void) | undefined
  onPrint: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const isDark = useShareThemeIsDark()
  const names: Record<TextSize, string> = {
    small: t('markdownReader.textSize.small', 'Small'),
    medium: t('markdownReader.textSize.medium', 'Medium'),
    large: t('markdownReader.textSize.large', 'Large')
  }
  const label = t('markdownReader.textSize.label', 'Text size')
  const widthNames = useReadingWidthNames()
  const widthLabel = t('markdownReader.width.label', 'Text width')
  const theme: ShareMenuItem = {
    icon: isDark ? Sun : Moon,
    label: isDark
      ? t('markdownReader.page.toLight', 'Switch to light')
      : t('markdownReader.page.toDark', 'Switch to dark'),
    onSelect: toggleShareTheme
  }
  return (
    <ShareMenu
      label={t('markdownReader.more', 'More')}
      className={isPhone ? '' : 'share-tool'}
      trigger={isPhone ? undefined : <Ellipsis aria-hidden />}
      groups={[
        isPhone
          ? [
              ...(onJump
                ? [
                    {
                      icon: Compass,
                      label: t('markdownReader.page.jump', 'Go to a section or a document'),
                      onSelect: onJump
                    }
                  ]
                : []),
              theme
            ]
          : folded
            ? [
                {
                  icon: Columns3,
                  label: folded.arePanelsShown
                    ? t('markdownReader.hidePanels', 'Hide side panels')
                    : t('markdownReader.showPanels', 'Show side panels'),
                  keys: shareShortcut('\\'),
                  onSelect: folded.onTogglePanels
                },
                theme
              ]
            : [],
        [
          {
            icon: Copy,
            label: t('markdownReader.page.copyAll', 'Copy all of it'),
            onSelect: () =>
              void copyShareText(
                markdown,
                t('markdownReader.page.copiedAll', 'The whole text is copied'),
                t
              )
          },
          {
            icon: Download,
            label: t('markdownReader.page.download', 'Download as Markdown'),
            onSelect: () => downloadText(fileName || `${title}.md`, markdown)
          },
          {
            icon: Printer,
            label: t('markdownReader.page.print', 'Print or save as PDF'),
            ...(isPhone ? {} : { keys: shareShortcut('P') }),
            onSelect: onPrint
          },
          {
            icon: FileCode,
            label: t(
              'auto.components.selfHostedArtifacts.shareViewer.viewSource',
              'View Markdown source'
            ),
            onSelect: () => openAppHttpLink('?raw=1')
          }
        ]
      ]}
    >
      <div className="share-menu-setting">
        {label}
        <ShareSegmented
          label={label}
          value={textSize}
          options={TEXT_SIZES.map((value) => ({ value, label: names[value] }))}
          onChange={onTextSize}
        />
      </div>
      {folded?.width ? (
        <>
          <div className="share-menu-setting">
            {widthLabel}
            <ShareSegmented
              label={widthLabel}
              value={READING_WIDTHS.find((name) => name === folded.width?.chosen)}
              options={READING_WIDTHS.map((value) => ({ value, label: widthNames[value][0] }))}
              onChange={folded.width.choose}
            />
          </div>
          <ShareWidthSlider width={folded.width} />
        </>
      ) : null}
    </ShareMenu>
  )
}
