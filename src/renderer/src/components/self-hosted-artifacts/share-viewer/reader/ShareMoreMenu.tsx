import { Compass, Copy, Download, Ellipsis, FileCode, Moon, Printer, Sun } from 'lucide-react'
import { TEXT_SIZES, type TextSize } from '@/components/markdown-reader/layout/reading-layout'
import { useTranslate } from '@/i18n/use-translate'
import { copyShareText } from './copy-share-text'
import { toggleShareTheme, useShareThemeIsDark } from './share-theme'
import { downloadText } from './share-comment-export'
import { openAppHttpLink } from '../viewer-app-link-shim'
import { ShareMenu } from './ShareMenu'
import { ShareSegmented } from './ShareSegmented'
import { shareShortcut } from './share-shortcut'

export function ShareMoreMenu({
  title,
  fileName,
  markdown,
  isPhone,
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
              {
                icon: isDark ? Sun : Moon,
                label: isDark
                  ? t('markdownReader.page.toLight', 'Switch to light')
                  : t('markdownReader.page.toDark', 'Switch to dark'),
                onSelect: toggleShareTheme
              }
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
    </ShareMenu>
  )
}
