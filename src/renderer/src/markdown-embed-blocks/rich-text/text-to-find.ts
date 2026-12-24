import type { Node } from '@tiptap/pm/model'
import {
  forEachRichMarkdownVisibleTextSegment,
  type RichMarkdownVisibleTextMap
} from '@/components/editor/rich-markdown/review/rich-markdown-visible-text-map'
import { htmlTableText, isHtmlTable } from './html-table'
import { forEachLooks } from './look-tags'

/** The text of `doc` as it is read: words on both sides of a tag that cannot be seen are one text. */
export function textToFind(doc: Node): RichMarkdownVisibleTextMap {
  const hiddenTags = new Set<number>()
  forEachLooks(doc, ({ byTag }, start) =>
    byTag.forEach((_look, offset) => hiddenTags.add(start + offset))
  )
  const segments: RichMarkdownVisibleTextMap['segments'] = []
  let text = ''
  forEachRichMarkdownVisibleTextSegment(doc, 0, doc.content.size, (segment) => {
    if (segment.kind === 'read-only-atom' && hiddenTags.has(segment.from)) {
      const before = segments.at(-1)
      if (before?.to === segment.from) {
        before.to = segment.to
      }
      return true
    }
    const atom = segment.kind === 'read-only-atom' ? doc.nodeAt(segment.from) : null
    const visibleFrom = text.length
    text += atom && isHtmlTable(atom) ? htmlTableText(atom) : segment.text
    segments.push({ ...segment, visibleFrom, visibleTo: text.length })
    return true
  })
  return { text, segments }
}
