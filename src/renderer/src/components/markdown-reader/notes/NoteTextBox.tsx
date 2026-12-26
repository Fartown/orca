import { useEffect, useLayoutEffect, useRef } from 'react'
import { useActiveEditorTransientDraft } from '@/components/diff-comments/active-diff-comment-drafts'
import { ImeTextarea } from '@/lib/text-input/ime/ime-text-field'
import { useTranslate } from '@/i18n/use-translate'

const MAX_HEIGHT = 240

/** Where a note or a reply is written: Enter saves it, Shift+Enter is a new line. */
export function NoteTextBox({
  value,
  placeholder,
  submitLabel,
  minHeight,
  isBusy,
  canSubmit = true,
  alert,
  onChange,
  onSubmit,
  onCancel
}: {
  value: string
  placeholder: string
  submitLabel: string
  minHeight: number
  isBusy: boolean
  canSubmit?: boolean
  alert?: string
  onChange: (value: string) => void
  onSubmit: () => void
  onCancel: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const box = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  // Its tab is not put to sleep with something half written in it.
  useActiveEditorTransientDraft(value.trim() !== '', box)
  useLayoutEffect(() => {
    const area = text.current
    if (area) {
      area.style.height = 'auto'
      area.style.height = `${Math.min(area.scrollHeight, MAX_HEIGHT)}px`
    }
  }, [value])
  useEffect(() => {
    const area = text.current
    area?.focus({ preventScroll: true })
    area?.setSelectionRange(area.value.length, area.value.length)
  }, [])
  const isReady = canSubmit && !isBusy && value.trim() !== ''
  return (
    <div ref={box} className="markdown-reader-note-box">
      <ImeTextarea
        ref={text}
        rows={1}
        style={{ minHeight }}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        readOnly={isBusy}
        className="scrollbar-editor"
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
          } else if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
            event.preventDefault()
            if (isReady) {
              onSubmit()
            }
          }
        }}
      />
      {alert ? (
        <p role="alert" className="text-xs text-destructive">
          {alert}
        </p>
      ) : null}
      <div className="markdown-reader-note-box-buttons">
        <kbd>↵</kbd>
        <button
          type="button"
          className="markdown-reader-button"
          disabled={isBusy}
          onClick={onCancel}
        >
          {t('common.cancel', 'Cancel')}
        </button>
        <button
          type="button"
          className="markdown-reader-button is-solid"
          disabled={!isReady}
          onClick={onSubmit}
        >
          {submitLabel}
        </button>
      </div>
    </div>
  )
}
