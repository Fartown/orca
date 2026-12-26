import type { MarkdownDocument } from '../../../../../shared/file-listing/file-document'
import type { MarkdownTocItem } from '../../editor/markdown/navigation/markdown-table-of-contents'

const SHOWN = 300
/** Of the whole workspace, only the best matches. */
const SHOWN_OF_OTHERS = 50

/** Lower is better; undefined is no match. */
function rank(name: string, path: string, words: readonly string[]): number | undefined {
  const lowerName = name.toLowerCase()
  const lowerPath = path.toLowerCase()
  if (!words.every((word) => lowerPath.includes(word) || lowerName.includes(word))) {
    return undefined
  }
  const [first = ''] = words
  if (lowerName.startsWith(first)) {
    return 0
  }
  return words.every((word) => lowerName.includes(word)) ? 1 : 2
}

export type JumpTargets = {
  headings: MarkdownTocItem[]
  group: MarkdownDocument[]
  others: MarkdownDocument[]
}

/**
 * Without a query: the headings of the document, from some way before the one that is read when there
 * are too many of them, and the documents that it is read with. All in their own order.
 */
export function jumpTargets(
  query: string,
  headings: readonly MarkdownTocItem[],
  group: readonly MarkdownDocument[],
  all: readonly MarkdownDocument[],
  {
    activeId,
    titleOf = () => undefined
  }: { activeId?: string; titleOf?: (document: MarkdownDocument) => string | undefined } = {}
): JumpTargets {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const holds = (text: string): boolean => {
    const lower = text.toLowerCase()
    return words.every((word) => lower.includes(word))
  }
  const at = headings.findIndex(({ id }) => id === activeId)
  const from = words.length > 0 ? 0 : Math.max(0, at - SHOWN / 2)
  const inGroup = new Set(group.map(({ relativePath }) => relativePath))
  return {
    headings: headings.filter(({ title }) => holds(title)).slice(from, from + SHOWN),
    group: group
      .filter((document) => holds(`${titleOf(document) ?? ''} ${document.relativePath}`))
      .slice(0, SHOWN),
    others:
      words.length === 0
        ? []
        : all
            .flatMap((document) => {
              const order = inGroup.has(document.relativePath)
                ? undefined
                : rank(document.name, document.relativePath, words)
              return order === undefined ? [] : [{ document, order }]
            })
            .sort((a, b) => a.order - b.order)
            .slice(0, SHOWN_OF_OTHERS)
            .map(({ document }) => document)
  }
}
