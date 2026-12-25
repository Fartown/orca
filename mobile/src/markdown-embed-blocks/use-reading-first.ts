import { useCallback, useContext, useEffect, useMemo, useState, type Ref } from 'react'
import type { HostInstance } from 'react-native'
import type { MobileMarkdownNoteBarProps } from '../files/session-documents/MobileMarkdownNoteBar'
import type { MarkdownDocState } from '../files/session-documents/session-document-state'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { isDrawnInReading } from './drawn-in-reading'
import { KeptDocumentContext } from './kept-documents'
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
  doc: ReadyDoc | null,
  onRefresh: () => void
): {
  /** `kept` out of sight while the document is edited; null when there is nothing to read first. */
  reading: 'shown' | 'kept' | null
  readingRef: Ref<HTMLDivElement>
  /** The editor goes while the reader looks at another tab, as that of any document does. */
  hasEditor: boolean
  /** Of what the editor is in, so that one opens where the other was. */
  editorRef: Ref<HostInstance> | undefined
  editing: boolean
  setEditing: (editing: boolean) => void
  /** Adds the way between the two to what is at the foot of the document. */
  withWay: (bar: Bar) => Bar
  /** Reads the document again, and the files that are shown in it. */
  refresh: () => void
  refreshes: number
} {
  const t = useMobileTranslation()
  const { isShown, keep } = useContext(KeptDocumentContext)
  // While it is read again after the reader gave up their changes, there is no document.
  const [content, setContent] = useState('')
  if (doc && doc.content !== content) {
    setContent(doc.content)
  }
  const isDrawn = useMemo(() => isDrawnInReading(content), [content])
  useEffect(() => keep(isDrawn), [isDrawn, keep])
  const [state, setState] = useState(UNTOUCHED)
  const [wasRead, setWasRead] = useState(false)
  const isClean = doc !== null && !doc.isDirty && !doc.saving
  const isReading = isDrawn && isClean && !(state.edits && doc.editable)
  const { readingRef, editorRef } = useKeptPlace(
    !isShown ? null : isReading ? 'reading' : 'editing'
  )
  const [refreshes, setRefreshes] = useState(0)
  // One that can no longer be edited is read again.
  if (isReading && state.edits) {
    setState(UNTOUCHED)
  } else if (doc?.isDirty && !state.edits) {
    setState({ ...state, edits: true })
  }
  if (wasRead ? !isDrawn : isReading) {
    setWasRead(!wasRead)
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
            onPress: () => setState({ ...UNTOUCHED, edits: true })
          }
        : {
            label: t('common.done', 'Done'),
            onPress: () => setState(UNTOUCHED)
          }
  return {
    reading: isReading ? 'shown' : isDrawn && wasRead ? 'kept' : null,
    readingRef,
    hasEditor: isShown && !isReading,
    editorRef: isDrawn ? editorRef : undefined,
    editing: state.editing,
    setEditing,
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
