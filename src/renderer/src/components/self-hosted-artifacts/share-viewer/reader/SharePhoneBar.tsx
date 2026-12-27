import type { ReactNode, Ref } from 'react'
import { List, Search } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { CommentCount } from '@/components/markdown-reader/notes/CommentCount'

/** On a phone: the section that is read, and three buttons. It is away while the text is read down. */
export function SharePhoneBar({
  barRef,
  section,
  position,
  count,
  hasNav,
  isNavOpen,
  areCommentsOpen,
  openComments,
  menu,
  findBar,
  onNav,
  onFind,
  onComments
}: {
  barRef: Ref<HTMLElement>
  section: string | undefined
  position: number
  count: number
  hasNav: boolean
  isNavOpen: boolean
  areCommentsOpen: boolean
  openComments: number
  menu: ReactNode
  findBar: ReactNode
  onNav: () => void
  onFind: () => void
  onComments: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <header ref={barRef} className="share-phone-bar">
      {findBar ?? (
        <>
          {hasNav ? (
            <button
              type="button"
              className="share-capsule share-section"
              data-share-panel-toggle
              aria-label={
                count > 0
                  ? t('markdownReader.page.navAt', 'Contents, section {{at}} of {{count}}', {
                      at: Math.max(1, position),
                      count
                    })
                  : t('markdownReader.openPanel', 'Open {{name}}', {
                      name: t('markdownReader.files.title', 'Files')
                    })
              }
              aria-expanded={isNavOpen}
              onClick={onNav}
            >
              <List aria-hidden />
              <span>{section ?? t('markdownReader.files.title', 'Files')}</span>
              {count > 0 ? (
                <small>
                  {Math.max(1, position)}/{count}
                </small>
              ) : null}
            </button>
          ) : null}
          <div className="share-capsule">
            <button
              type="button"
              aria-label={t('markdownReader.page.find', 'Find in the document')}
              onClick={onFind}
            >
              <Search aria-hidden />
            </button>
            <button
              type="button"
              data-share-panel-toggle
              aria-label={t('markdownReader.openNotes', '{{count}} open comments', {
                count: openComments,
                defaultValue_one: '{{count}} open comment'
              })}
              aria-expanded={areCommentsOpen}
              onClick={onComments}
            >
              <CommentCount count={openComments} />
            </button>
            {menu}
          </div>
        </>
      )}
    </header>
  )
}
