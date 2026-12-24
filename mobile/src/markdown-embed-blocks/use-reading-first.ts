import { useCallback, useMemo, useState } from 'react'
import type { HostInstance } from 'react-native'
import type { MobileMarkdownNoteBarProps } from '../files/session-documents/MobileMarkdownNoteBar'
import type { MarkdownDocState } from '../files/session-documents/session-document-state'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { isDrawnInReading } from './drawn-in-reading'
import { useKeptPlace } from './use-kept-place'

type ReadyDoc = Extract<MarkdownDocState, { status: 'ready' }>
type Bar = MobileMarkdownNoteBarProps | null

/** `edits` lasts until the reader is done; `editing` only as long as the caret is in the document. */
const UNTOUCHED = { edits: false, editing: false }

/**
 * A document with something in it that its editor would show as tags or source is read first, and
 * edited when the reader wants to. Any other is edited where it is read.
 */
export function useReadingFirst(
  documentId: string,
  doc: ReadyDoc | null,
  onRefresh: () => void
): {
  isReading: boolean
  editing: boolean
  setEditing: (editing: boolean) => void
  /** Adds the way between the two to what is at the foot of the document. */
  withWay: (bar: Bar) => Bar
  /** Of what either of them is in, so that one opens where the other was. */
  frameRef: ((host: HostInstance | null) => void) | undefined
  /** Reads the document again, and the files that are shown in it. */
  refresh: () => void
  refreshes: number
} {
  const t = useMobileTranslation()
  const content = doc?.content ?? ''
  const isDrawn = useMemo(() => isDrawnInReading(content), [content])
  const [state, setState] = useState({ documentId, ...UNTOUCHED })
  const isClean = doc !== null && !doc.isDirty && !doc.saving
  const isReading = isDrawn && isClean && !(state.edits && doc.editable)
  const keptPlaceRef = useKeptPlace(documentId, isReading)
  const [refreshes, setRefreshes] = useState(0)
  // The same reader shows one tab after another, and one that can no longer be edited is read again.
  if (state.documentId !== documentId || (isReading && state.edits)) {
    setState({ documentId, ...UNTOUCHED })
  } else if (doc?.isDirty && !state.edits) {
    setState({ ...state, edits: true })
  }
  const setEditing = useCallback((editing: boolean) => {
    setState((now) =>
      now.editing === editing ? now : { ...now, editing, edits: now.edits || editing }
    )
  }, [])
  const way =
    !isDrawn || !isClean || !doc.editable
      ? null
      : isReading
        ? {
            label: t('common.edit', 'Edit'),
            onPress: () => setState({ documentId, ...UNTOUCHED, edits: true })
          }
        : {
            label: t('common.done', 'Done'),
            onPress: () => setState({ documentId, ...UNTOUCHED })
          }
  return {
    isReading,
    editing: state.editing,
    setEditing,
    frameRef: isDrawn ? keptPlaceRef : undefined,
    refresh: () => {
      setRefreshes((count) => count + 1)
      onRefresh()
    },
    refreshes,
    withWay: (bar) =>
      !way
        ? bar
        : bar?.primary
          ? { ...bar, quiet: way }
          : { ...bar, primary: { ...way, secondary: true } }
  }
}
