import { useCallback, useEffect, useRef, type RefObject } from 'react'

/**
 * Whether a key pressed on `target` is for what is in `frame`. A panel that is put away takes the focus with it,
 * and the keys after that land on the body: they are for whoever had the focus last.
 */
export function useKeysAreFor(
  frame: RefObject<HTMLElement | null>
): (target: EventTarget | null) => target is Element {
  const hadFocus = useRef(false)
  useEffect(() => {
    const onFocusIn = ({ target }: FocusEvent): void => {
      hadFocus.current = target instanceof Node && Boolean(frame.current?.contains(target))
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [frame])
  return useCallback(
    (target): target is Element => {
      const element = frame.current
      if (!element || !(target instanceof Element)) {
        return false
      }
      return (
        element.contains(target) ||
        (target === document.body && hadFocus.current && element.clientWidth > 0)
      )
    },
    [frame]
  )
}
