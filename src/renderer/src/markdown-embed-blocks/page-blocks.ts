import { useLayoutEffect, type RefObject } from 'react'

/** On the element of every block that shows a web page, or will once the reader is near. */
export const PAGE_BLOCK = '[data-page-block]'
/** A part of a long document, of which only those near the reader are there. */
const NUMBERED_PART = 'data-preview-block-index'
/** What a document is shown in: a preview, an editor, one message of a chat. */
const DOCUMENT = `[${NUMBERED_PART}], .markdown-body, .ProseMirror, .native-chat-markdown`

/** A page as it is written, or how to read it from the file it is in. */
export type PageText = string | (() => Promise<string | null>)

export const pageTexts = new WeakMap<Element, PageText>()

/** Says which page the `data-page-block` element at `ref` stands for. */
export function usePageText(ref: RefObject<Element | null>, text: PageText): void {
  useLayoutEffect(() => {
    if (ref.current) {
      pageTexts.set(ref.current, text)
    }
  }, [ref, text])
}

/**
 * Where the page of `source` around `inside` is among those written just like it, or null when
 * the text there has changed since.
 */
export function placeOfPage(inside: Element, source: string): string | null {
  const block = inside.closest(PAGE_BLOCK)
  const root = block?.closest(DOCUMENT)
  if (!block || !root || pageTexts.get(block) !== source) {
    return null
  }
  const alike = Array.from(root.querySelectorAll(PAGE_BLOCK)).filter(
    (other) => pageTexts.get(other) === source
  )
  return `${root.getAttribute(NUMBERED_PART)} ${alike.indexOf(block)}`
}
