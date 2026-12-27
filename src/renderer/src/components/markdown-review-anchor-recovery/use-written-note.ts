import { useCallback, useState, type RefCallback } from 'react'

type Written = {
  body: string
  /** Null when it was not in the input, and undefined for an input that is yet to be opened. */
  caret?: [number, number] | null
}

/** Holds what is written so far, for the input that is drawn for it later on. */
export type WrittenNote = { read: () => Written; write: (written: Written) => void }

export function createWrittenNote(body = ''): WrittenNote {
  let latest: Written = { body }
  return {
    read: () => latest,
    write: (written) => {
      latest = written
    }
  }
}

const fit = (textarea: HTMLTextAreaElement): void => {
  textarea.style.height = 'auto'
  textarea.style.height = `${Math.min(textarea.scrollHeight, 240)}px`
}

/** The text of a note that is being written, which is still there when its input is drawn elsewhere. */
export function useWrittenNote(note: WrittenNote): {
  body: string
  textareaRef: RefCallback<HTMLTextAreaElement>
  onWrite: (textarea: HTMLTextAreaElement) => void
} {
  const [body, setBody] = useState(() => note.read().body)
  const textareaRef = useCallback(
    (textarea: HTMLTextAreaElement) => {
      const { body: written, caret } = note.read()
      if (written) {
        fit(textarea)
      }
      if (caret !== null) {
        textarea.focus({ preventScroll: true })
        textarea.setSelectionRange(...(caret ?? [written.length, written.length]))
      }
      if (caret === undefined) {
        // Focus alone would bring it to the middle, and the block it is on out of sight.
        textarea.parentElement?.scrollIntoView({ block: 'nearest' })
      }
      return () => {
        const { value, selectionStart, selectionEnd } = textarea
        const hasCaret = textarea === document.activeElement
        note.write({ body: value, caret: hasCaret ? [selectionStart, selectionEnd] : null })
      }
    },
    [note]
  )
  const onWrite = useCallback(
    (textarea: HTMLTextAreaElement): void => {
      setBody(textarea.value)
      note.write({ body: textarea.value, caret: null })
      fit(textarea)
    },
    [note]
  )
  return { body, textareaRef, onWrite }
}
