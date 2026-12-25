import { useCallback, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useIsInReader } from '../reader-session'

const WIDEST = 720
const BELOW = 8

/** Puts the box a note is written in right below the selected words, over the text and moving with it. */
function placeBelow(host: HTMLElement, block: HTMLElement, scroller: HTMLElement): () => void {
  const selection = window.getSelection()
  const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null
  const words =
    range && block.contains(range.commonAncestorContainer) ? range.getBoundingClientRect() : null
  const at = block.getBoundingClientRect()
  const below = (words ?? at).bottom - at.top
  const start = (words ?? at).left - at.left
  const place = (): void => {
    const from = scroller.getBoundingClientRect()
    const now = block.getBoundingClientRect()
    const text = (block.closest('.markdown-body') ?? block).getBoundingClientRect()
    const { paddingLeft, paddingRight } = getComputedStyle(block.closest('.markdown-body') ?? block)
    const textStart = text.left + Number.parseFloat(paddingLeft) - from.left
    const textSize = text.width - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight)
    const width = Math.min(WIDEST, textSize)
    host.style.width = `${width}px`
    host.style.top = `${now.top + below - from.top + scroller.scrollTop + BELOW}px`
    const left = now.left + start - from.left
    host.style.left = `${Math.max(textStart, Math.min(left, textStart + textSize - width))}px`
  }
  scroller.append(host)
  place()
  const sizes = new ResizeObserver(place)
  sizes.observe(block.closest('.markdown-body') ?? block)
  return () => {
    sizes.disconnect()
    host.remove()
  }
}

/** Where the box is in a reader; elsewhere it stays in its block. */
export function ComposerPlace({ children }: { children: ReactNode }): ReactNode {
  return useIsInReader() ? <OverText>{children}</OverText> : children
}

function OverText({ children }: { children: ReactNode }): React.JSX.Element {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const attach = useCallback((marker: HTMLElement | null) => {
    const block = marker?.closest<HTMLElement>('[data-annotation-block-key]')
    const scroller = marker?.closest<HTMLElement>('.markdown-preview')
    if (!block || !scroller) {
      return undefined
    }
    const element = document.createElement('div')
    element.className = 'markdown-reader-composer'
    element.dataset.orcaExportHide = 'true'
    const remove = placeBelow(element, block, scroller)
    // Only then is the box put in it, so that it takes the focus where it is.
    setHost(element)
    return remove
  }, [])
  return (
    <>
      <span ref={attach} hidden />
      {host && createPortal(children, host)}
    </>
  )
}
