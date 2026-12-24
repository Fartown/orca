/** On the element of every block that shows a web page. */
const PAGE_BLOCK = '[data-page-block]'
/** A part of a long document, of which only those near the reader are there. */
const NUMBERED_PART = 'data-preview-block-index'
/** What a document is shown in: a preview, an editor, one message of a chat. */
const DOCUMENT = `[${NUMBERED_PART}], .markdown-body, .ProseMirror, .native-chat-markdown`

/** The page each of these elements shows, as it is written. */
export const pageSources = new WeakMap<Element, string>()

/**
 * Where the page of `source` around `inside` is among those written just like it, or null when
 * the text there has changed since.
 */
export function placeOfPage(inside: Element, source: string): string | null {
  const block = inside.closest(PAGE_BLOCK)
  const root = block?.closest(DOCUMENT)
  if (!block || !root || pageSources.get(block) !== source) {
    return null
  }
  const alike = Array.from(root.querySelectorAll(PAGE_BLOCK)).filter(
    (other) => pageSources.get(other) === source
  )
  return `${root.getAttribute(NUMBERED_PART)} ${alike.indexOf(block)}`
}
