import { useEffect, useEffectEvent } from 'react'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'

/** Asks `actionOf` about each key ahead of all there is behind the board; who came last is asked first. */
export function useBoardKeys(
  active: boolean,
  actionOf: (event: KeyboardEvent) => (() => void) | undefined
): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const act = isImeOwnedKeyboardEvent(event) ? undefined : actionOf(event)
    if (act) {
      event.preventDefault()
      event.stopImmediatePropagation()
      act()
    }
  })
  useEffect(() => {
    if (!active) {
      return
    }
    addAppKeyListener('keydown', onKeyDown, { first: true })
    return () => removeAppKeyListener('keydown', onKeyDown)
  }, [active])
}

export const isCommand = (event: KeyboardEvent, key: string): boolean =>
  (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === key
