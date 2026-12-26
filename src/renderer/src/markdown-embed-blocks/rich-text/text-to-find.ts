import type { Node } from '@tiptap/pm/model'
import {
  forEachRichMarkdownVisibleTextSegment,
  type RichMarkdownVisibleTextMap
} from '@/components/editor/rich-markdown/review/rich-markdown-visible-text-map'
import { htmlTableText, isHtmlTable } from './html-table'
import { lookTagPlaces } from './seen-text'

/** The text of `doc` as it is read: words on both sides of a tag that cannot be seen are one text. */
export function textToFind(doc: Node): RichMarkdownVisibleTextMap {
  const hiddenTags = lookTagPlaces(doc)
  const segments: RichMarkdownVisibleTextMap['segments'] = []
  let text = ''
  forEachRichMarkdownVisibleTextSegment(
    doc,
    0,
    doc.content.size,
    (segment) => {
      const visibleFrom = text.length
      if (segment.kind === 'read-only-atom' && hiddenTags.has(segment.from)) {
        // Apart from the words before it: replacing those must not take the tag away.
        segments.push({ ...segment, kind: 'text', text: '', visibleFrom, visibleTo: visibleFrom })
        return true
      }
      const atom = segment.kind === 'read-only-atom' ? doc.nodeAt(segment.from) : null
      text += atom && isHtmlTable(atom) ? htmlTableText(atom) : segment.text
      segments.push({ ...segment, visibleFrom, visibleTo: text.length })
      return true
    },
    { paragraphSoftBreaksAsSpaces: true }
  )
  return { text, segments }
}
