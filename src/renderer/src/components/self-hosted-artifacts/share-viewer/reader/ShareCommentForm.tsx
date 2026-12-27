import { useEffect, useRef, useState } from 'react'
import { ImeTextarea } from '@/lib/text-input/ime/ime-text-field'
import { useTranslate } from '@/i18n/use-translate'
import { postErrorMessage, type ComposerError } from '../ReviewCommentComposer'

const isTouch = window.matchMedia('(pointer: coarse)')
const storageKey = (key: string): string => `orca.shareViewer.draft:${key}`

function storedDraft(key: string): string | null {
  try {
    return sessionStorage.getItem(storageKey(key))
  } catch {
    return null
  }
}

function keepDraft(key: string, body: string | null): void {
  try {
    if (body === null) {
      sessionStorage.removeItem(storageKey(key))
    } else {
      sessionStorage.setItem(storageKey(key), body)
    }
  } catch {
    // Kept in the box only.
  }
}

/** Where a comment, a reply or an edit is written. What is not sent yet is still there after a reload. */
export function ShareCommentForm({
  draftKey,
  submitLabel,
  placeholder,
  initialBody = '',
  maxLength,
  room,
  onSubmit,
  onCancel
}: {
  draftKey: string
  submitLabel: string
  placeholder?: string
  initialBody?: string
  maxLength: number
  room?: 'tall' | 'middle'
  /** Null once it is saved; `false` when what went wrong was already said. */
  onSubmit: (body: string) => Promise<ComposerError | false | null>
  onCancel: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [body, setBody] = useState(() => storedDraft(draftKey) ?? initialBody)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<ComposerError | null>(null)
  const form = useRef<HTMLFormElement>(null)
  // While it grows, and when the keyboard of a phone takes half of the window.
  useEffect(() => {
    const element = form.current
    if (!element) {
      return
    }
    // What is edited goes on at its end.
    const field = element.querySelector('textarea')
    field?.setSelectionRange(field.value.length, field.value.length)
    const reveal = (): void => {
      element.scrollIntoView({ block: 'nearest' })
      element.lastElementChild?.scrollIntoView({ block: 'nearest' })
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(element)
    const list = element.closest('.share-comment-list')
    if (list) {
      observer.observe(list)
    }
    const onResize = (): number => requestAnimationFrame(reveal)
    window.addEventListener('resize', onResize)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [])
  const cancel = (): void => {
    // The words wait for the text that is chosen instead of the one that is gone.
    if (error !== 'target-changed') {
      keepDraft(draftKey, null)
    }
    onCancel()
  }
  const submit = async (): Promise<void> => {
    if (!body.trim() || isSaving) {
      return
    }
    setIsSaving(true)
    setError(null)
    const failure = await onSubmit(body.trim()).catch(() => 'failed' as const)
    if (failure === null) {
      keepDraft(draftKey, null)
      return
    }
    setIsSaving(false)
    setError(failure || null)
  }
  return (
    <form
      ref={form}
      className="share-comment-form"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <ImeTextarea
        autoFocus
        className={room && `is-${room}`}
        aria-label={placeholder ?? submitLabel}
        placeholder={placeholder}
        maxLength={maxLength}
        value={body}
        onChange={({ target }) => {
          setBody(target.value)
          keepDraft(draftKey, target.value)
        }}
        onKeyDown={(event) => {
          const isCommand = event.metaKey || event.ctrlKey
          // On a phone the return key is for a new line.
          if (event.key === 'Enter' && (isCommand || (!event.shiftKey && !isTouch.matches))) {
            event.preventDefault()
            void submit()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            cancel()
          }
        }}
      />
      {error ? (
        <p role="alert" className="share-comment-error">
          {error === 'target-changed'
            ? t(
                'markdownReader.page.textGone',
                'This text is gone. Cancel and select another one; your words are kept.'
              )
            : error === 'document-changed'
              ? t(
                  'markdownReader.page.justChanged',
                  'The document has just changed. Try again in a moment.'
                )
              : postErrorMessage(error, t)}
        </p>
      ) : null}
      <footer>
        <kbd>↵</kbd>
        <button type="button" className="share-button" disabled={isSaving} onClick={cancel}>
          {t('auto.components.selfHostedArtifacts.shareViewer.commentCancel', 'Cancel')}
        </button>
        <button
          type="submit"
          className="share-button is-solid"
          disabled={isSaving || body.trim() === ''}
        >
          {submitLabel}
        </button>
      </footer>
    </form>
  )
}
