import { useEffect, useEffectEvent, useRef } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { titleLine } from '../document-info/title-line'
import { useReaderDocument, type ReaderDocument } from '../reader-document'
import {
  useReaderSession,
  useReaderSnapshot,
  type ReaderSession,
  type ReaderView
} from '../reader-session'
import { nextChange, showChange } from './changes-in-text'
import { compareMarkdown } from './compare-markdown'
import { CompareBar } from './CompareBar'
import { markSeen, seenKey } from './seen-versions'
import { useDocumentChanges } from './use-document-changes'

/** What was taken out is no part of the document: not to be commented on, or exported. */
const REMOVED = { dataOrcaExportHide: 'true' }
const BAR = 64
const TOAST_MS = 6000

/** Compares a document with what was read last, and says so when it changes while it is read. */
export function Comparison({
  session,
  view,
  document: { file, content }
}: {
  session: ReaderSession
  view: ReaderView
  document: ReaderDocument
}): null {
  const t = useTranslate()
  const { changes, before, isInText } = useDocumentChanges({ file, content })
  const isComparing = useReaderSnapshot(
    ({ compared, shownChange }) => compared !== null && shownChange !== null
  )
  const { scroller, body } = view
  const goToNearest = (): void => {
    const at = nextChange({ scroller, body }, scroller.getBoundingClientRect().top + BAR)
    session.update({ shownChange: at })
    showChange({ scroller, body }, at)
  }
  const shown = useRef(content)
  const tellOfUpdate = useEffectEvent((count: number): void => {
    const isUpdate = shown.current !== content
    shown.current = content
    // What the reader types is no news to them, and a tab that is put away has no size.
    if (!isUpdate || count === 0 || file.isDirty || scroller.clientHeight === 0) {
      return
    }
    toast(
      t('markdownReader.page.updated', 'The document was updated: {{count}} changes', {
        count,
        defaultValue_one: 'The document was updated: {{count}} change'
      }),
      {
        id: `markdown-reader-updated:${seenKey(file)}`,
        duration: TOAST_MS,
        action: {
          label: t('markdownReader.page.view', 'Show'),
          onClick: () => (isComparing ? goToNearest() : session.update({ shownChange: 0 }))
        }
      }
    )
  })
  const isDifferent = isInText && changes.length > 0
  const besideText = isInText ? 0 : changes.length
  useEffect(() => {
    if (!isDifferent || before === null) {
      session.update({ compared: null })
      tellOfUpdate(besideText)
      return
    }
    // After the document itself is there.
    const timer = setTimeout(() => {
      const next = compareMarkdown(before, content, {
        titleLine: titleLine(content),
        removedProperties: REMOVED,
        footnoteLabel: t('markdownReader.footnotes', 'Footnotes'),
        noteOnRemoved: (count) =>
          t('markdownReader.changes.removedHere', '{{count}} paragraphs were removed here', {
            count,
            defaultValue_one: '{{count}} paragraph was removed here'
          })
      })
      if (next.changes > 0) {
        session.update({ compared: next })
      } else {
        void markSeen(file, content)
      }
      tellOfUpdate(next.changes)
    })
    return () => clearTimeout(timer)
  }, [session, file, content, before, isDifferent, besideText, t])
  useEffect(() => () => session.update({ compared: null, shownChange: null }), [session])

  const start = useEffectEvent(goToNearest)
  useEffect(() => {
    if (isComparing) {
      start()
    }
  }, [isComparing])
  return null
}

/** Below the line about the document, and at the top of the window once that is scrolled away. */
export function ComparisonBar(): React.JSX.Element | null {
  const reader = useReaderDocument()
  const session = useReaderSession()
  const { view, compared, shownChange } = useReaderSnapshot((snapshot) => snapshot)
  if (!reader || !session || !view || compared === null || shownChange === null) {
    return null
  }
  return (
    <CompareBar
      at={Math.min(shownChange, compared.changes - 1)}
      changes={compared.changes}
      added={compared.added}
      removed={compared.removed}
      onStep={(at) => {
        session.update({ shownChange: at })
        showChange(view, at)
      }}
      onMarkRead={() => {
        session.update({ shownChange: null })
        void markSeen(reader.file, reader.content)
      }}
      onClose={() => session.update({ shownChange: null })}
    />
  )
}
