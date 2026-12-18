import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { isMentionTriggerAt } from '../../../../../../shared/native-chat/input/composer/native-chat-composer-autocomplete'
import type { NativeChatComposerInput } from '../editor/native-chat-composer-input'

// `#` opens only after whitespace; `@` follows the shared trigger rule.
function isTriggerAt(value: string, at: number, sigil: string): boolean {
  return sigil === '@'
    ? isMentionTriggerAt(value, at)
    : value[at] === sigil && (at === 0 || /\s/.test(value[at - 1]))
}

export function useNativeChatPickerDismissal(
  context: string,
  inputRef: RefObject<NativeChatComposerInput | null>
) {
  const [dismissed, setDismissed] = useState<{ context: string; triggerKey: string } | null>(null)
  const release = useRef<(() => void) | null>(null)
  const clear = useCallback(() => {
    release.current?.()
    release.current = null
    setDismissed(null)
  }, [])
  useEffect(() => {
    clear()
    return () => {
      release.current?.()
      release.current = null
    }
  }, [context, clear])

  const dismiss = useCallback(
    (triggerKey: string) => {
      clear()
      setDismissed({ context, triggerKey })
      const input = inputRef.current
      if (input && /^[@#]:/.test(triggerKey)) {
        const sigil = triggerKey.charAt(0)
        release.current =
          input.trackTextPosition?.(Number(triggerKey.slice(2)), (at) => {
            if (at === null || !isTriggerAt(input.value, at, sigil)) {
              clear()
            } else {
              setDismissed({ context, triggerKey: `${sigil}:${at}` })
            }
          }) ?? null
      }
    },
    [clear, context, inputRef]
  )
  const handleMentionChange = useCallback(
    (value: string, triggerKey: string): boolean => {
      if (!/^[@#]:/.test(triggerKey)) {
        return false
      }
      // The editor owns occurrence identity, independently of query text and caret moves.
      if (
        !release.current &&
        !isTriggerAt(value, Number(triggerKey.slice(2)), triggerKey.charAt(0))
      ) {
        clear()
      }
      return true
    },
    [clear]
  )
  return { dismissed, dismiss, clear, handleMentionChange }
}
