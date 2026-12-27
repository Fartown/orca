import { titleIn } from '@/components/markdown-reader/document-info/title-heading'

/** The heading that an element of the document is under, for when the text around it is covered. */
export function sectionOf(element: Element): string {
  const body = element.closest<HTMLElement>('.markdown-body')
  const headings = body?.querySelectorAll('h1, h2, h3, h4, h5, h6')
  const heading = Array.from(headings ?? []).findLast(
    (each) => each.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING
  )
  // The title of the document is no section of it.
  if (!body || heading === titleIn(body)) {
    return ''
  }
  return Array.from(heading?.childNodes ?? [])
    .filter((part) => !(part instanceof Element && part.matches('[data-orca-export-hide]')))
    .map((part) => part.textContent)
    .join('')
    .trim()
}
