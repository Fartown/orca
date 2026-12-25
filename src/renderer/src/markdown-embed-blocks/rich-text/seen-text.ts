import type { Node } from '@tiptap/pm/model'
import {
  forEachRichMarkdownVisibleTextSegment,
  type RichMarkdownVisibleTextSegment
} from '@/components/editor/rich-markdown/review/rich-markdown-visible-text-map'
import { htmlTableText, isHtmlTable } from './html-table'
import { forEachLooks } from './look-tags'
import { readRichEmbedTag } from './RichEmbedTag'
import { isRichHtmlImage } from './RichHtmlImage'

type Segment = Omit<RichMarkdownVisibleTextSegment, 'visibleFrom' | 'visibleTo'>

/** Where the tags are that only show in how the text between them looks. */
export function lookTagPlaces(doc: Node): ReadonlySet<number> {
  const places = new Set<number>()
  forEachLooks(doc, ({ byTag }, start) =>
    byTag.forEach((_look, offset) => places.add(start + offset))
  )
  return places
}

/**
 * Visits the text of `doc` between two places as a reader sees it, like the preview: a table has
 * its words, and a tag that stands for a drawing or a picture, or for a look, has none.
 */
export function seenTextOf(
  doc: Node
): (from: number, to: number, visit: (segment: Segment) => void) => void {
  const lookTags = lookTagPlaces(doc)
  return (from, to, visit) =>
    forEachRichMarkdownVisibleTextSegment(doc, from, to, (segment) => {
      const atom = segment.kind === 'read-only-atom' ? doc.nodeAt(segment.from) : null
      if (atom && isHtmlTable(atom)) {
        visit({ ...segment, text: htmlTableText(atom) })
      } else if (
        !atom ||
        !(lookTags.has(segment.from) || readRichEmbedTag(atom) || isRichHtmlImage(atom))
      ) {
        visit(segment)
      }
      return true
    })
}

/** What a note on the selected text quotes. */
export function selectedSeenText({
  doc,
  selection: { from, to }
}: {
  doc: Node
  selection: { from: number; to: number }
}): string {
  let text = ''
  seenTextOf(doc)(from, to, (segment) => {
    text += segment.text
  })
  return text.trim()
}
