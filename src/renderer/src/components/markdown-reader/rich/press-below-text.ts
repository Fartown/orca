import type { Editor } from '@tiptap/react'

/** A press below the end of a short document is in it, as in an editor that fills the window. */
export function takePressBelowText(
  event: React.MouseEvent<HTMLElement>,
  editor: Editor | null
): boolean {
  const { button, target, currentTarget, clientX, clientY } = event
  if (!editor || button !== 0 || target !== currentTarget) {
    return false
  }
  const isOnScrollbar =
    clientX >= currentTarget.getBoundingClientRect().left + currentTarget.clientWidth
  if (isOnScrollbar || clientY <= editor.view.dom.getBoundingClientRect().bottom) {
    return false
  }
  event.preventDefault()
  editor.commands.focus('end', { scrollIntoView: false })
  return true
}
