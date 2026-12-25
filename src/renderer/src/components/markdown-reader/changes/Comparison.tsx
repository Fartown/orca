import { useEffect } from 'react'
import { titleLine } from '../document-info/title-line'
import type { ReaderDocument } from '../reader-document'
import { useReaderSnapshot, type ReaderSession, type ReaderView } from '../reader-session'
import { nextChange, showChange } from './changes-in-text'
import { compareMarkdown } from './compare-markdown'
import { CompareBar } from './CompareBar'
import { markSeen } from './seen-versions'
import { useDocumentChanges } from './use-document-changes'

/** What was taken out is no part of the document: not to be commented on, or exported. */
const REMOVED = { dataOrcaExportHide: 'true' }
const BAR = 64

/** Compares a document with what was read last, and has the bar to go through the changes. */
export function Comparison({
  session,
  view,
  document: { file, content }
}: {
  session: ReaderSession
  view: ReaderView
  document: ReaderDocument
}): React.JSX.Element | null {
  const { changes, before, isInText } = useDocumentChanges({ file, content })
  const compared = useReaderSnapshot((snapshot) => snapshot.compared)
  const shown = useReaderSnapshot(({ shownChange }) => shownChange)
  const isDifferent = isInText && changes.length > 0
  useEffect(() => {
    if (!isDifferent || before === null) {
      session.update({ compared: null })
      return
    }
    // After the document itself is there.
    const timer = setTimeout(() => {
      const next = compareMarkdown(before, content, {
        titleLine: titleLine(content),
        removedProperties: REMOVED
      })
      if (next.changes > 0) {
        session.update({ compared: next })
      } else {
        void markSeen(file, content)
      }
    })
    return () => clearTimeout(timer)
  }, [session, file, content, before, isDifferent])
  useEffect(() => () => session.update({ compared: null, shownChange: null }), [session])

  const isComparing = compared !== null && shown !== null
  const { scroller, body } = view
  const goTo = (at: number): void => {
    session.update({ shownChange: at })
    showChange({ scroller, body }, at)
  }
  useEffect(() => {
    if (isComparing) {
      const at = nextChange({ scroller, body }, scroller.getBoundingClientRect().top + BAR)
      session.update({ shownChange: at })
      showChange({ scroller, body }, at)
    }
  }, [isComparing, session, scroller, body])
  return isComparing ? (
    <CompareBar
      at={Math.min(shown, compared.changes - 1)}
      changes={compared.changes}
      added={compared.added}
      removed={compared.removed}
      onStep={goTo}
      onMarkRead={() => {
        session.update({ shownChange: null })
        void markSeen(file, content)
      }}
      onClose={() => session.update({ shownChange: null })}
    />
  ) : null
}
