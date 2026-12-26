import type React from 'react'
import { useSyncExternalStore } from 'react'
import { Check, LoaderCircle, TriangleAlert } from 'lucide-react'

/** What the modules of the page say in a line; it stands in for the app's own (`sonner`). */
type Tone = 'done' | 'failed' | 'busy'
type ToastOptions = {
  description?: React.ReactNode
  action?: { label: React.ReactNode; onClick: () => void }
}
type Shown = ToastOptions & { id: number; tone: Tone; message: React.ReactNode }

const ICONS = {
  done: <Check aria-hidden />,
  failed: <TriangleAlert aria-hidden />,
  busy: <LoaderCircle aria-hidden />
}
const DONE_MS = 2400
const FAILED_MS = 4000
/** Long enough to press what it offers. */
const ACTION_MS = 6000

let shown: Shown | null = null
let count = 0
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function show(next: Shown | null): void {
  shown = next
  listeners.forEach((listener) => listener())
}

/** A new one takes the place of the one before it. */
function say(tone: Tone, message: React.ReactNode, options: ToastOptions = {}): number {
  clearTimeout(timer)
  count += 1
  show({ id: count, tone, message, ...options })
  if (tone !== 'busy') {
    timer = setTimeout(
      () => show(null),
      options.action ? ACTION_MS : tone === 'failed' ? FAILED_MS : DONE_MS
    )
  }
  return count
}

const done = (message: React.ReactNode, options?: ToastOptions): number =>
  say('done', message, options)
const failed = (message: React.ReactNode, options?: ToastOptions): number =>
  say('failed', message, options)

export const toast = Object.assign(done, {
  success: done,
  message: done,
  info: done,
  warning: failed,
  error: failed,
  loading: (message: React.ReactNode, options?: ToastOptions): number =>
    say('busy', message, options),
  dismiss: (id?: number): void => {
    if (id === undefined || shown?.id === id) {
      clearTimeout(timer)
      show(null)
    }
  }
})

const SLOW_MS = 200

/** Says that `work` goes on, once it takes long enough to wonder. */
export async function toastWhile<T>(message: string, work: Promise<T>): Promise<T> {
  let id: number | undefined
  const slow = setTimeout(() => {
    id = toast.loading(message)
  }, SLOW_MS)
  try {
    return await work
  } finally {
    clearTimeout(slow)
    if (id !== undefined) {
      toast.dismiss(id)
    }
  }
}

export function Toaster(): React.JSX.Element {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => shown
  )
  return (
    <div role="status" aria-live="polite" className="share-toaster" data-share-comment-chrome="">
      {current ? (
        <p key={current.id} className={`share-toast is-${current.tone}`}>
          {ICONS[current.tone]}
          <span>
            {current.message}
            {current.description ? <> {current.description}</> : null}
          </span>
          {current.action ? (
            <button
              type="button"
              onClick={() => {
                const { action } = current
                toast.dismiss()
                action?.onClick()
              }}
            >
              {current.action.label}
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  )
}
