import { useCallback, useState, type RefCallback, type RefObject } from 'react'

/** What is in the input of a note, with the caret when that is in it. */
export type WrittenNote = { body: string; caret: [number, number] | null }

const fit = (textarea: HTMLTextAreaElement): void => {
  textarea.style.height = 'auto'
  textarea.style.height = `${Math.min(textarea.scrollHeight, 240)}px`
}

/** The text of a note that is being written, which is still there when its input is drawn elsewhere. */
export function useWrittenNote(writtenRef: RefObject<WrittenNote | null>): {
  body: string
  textareaRef: RefCallback<HTMLTextAreaElement>
  onWrite: (textarea: HTMLTextAreaElement) => void
} {
  const [body, setBody] = useState(() => writtenRef.current?.body ?? '')
  const textareaRef = useCallback(
    (textarea: HTMLTextAreaElement) => {
      const written = writtenRef.current
      if (!written || written.caret) {
        textarea.focus({ preventScroll: true })
      }
      if (!written) {
        // Focus alone would bring it to the middle, and the block it is on out of sight.
        textarea.parentElement?.scrollIntoView({ block: 'nearest' })
      } else if (written.caret) {
        textarea.setSelectionRange(...written.caret)
      }
      if (written?.body) {
        fit(textarea)
      }
      return () => {
        const { value, selectionStart, selectionEnd } = textarea
        const hasCaret = textarea === document.activeElement
        writtenRef.current = {
          body: value,
          caret: hasCaret ? [selectionStart, selectionEnd] : null
        }
      }
    },
    [writtenRef]
  )
  const onWrite = useCallback(
    (textarea: HTMLTextAreaElement): void => {
      setBody(textarea.value)
      writtenRef.current = { body: textarea.value, caret: null }
      fit(textarea)
    },
    [writtenRef]
  )
  return { body, textareaRef, onWrite }
}
