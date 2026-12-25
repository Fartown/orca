import type { MarkdownDocument } from '../../../../../shared/file-listing/file-document'
import type { MarkdownTocItem } from '../../editor/markdown/navigation/markdown-table-of-contents'

const SHOWN = 50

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

function matching<T>(
  items: readonly T[],
  words: readonly string[],
  read: (item: T) => [name: string, path: string]
): T[] {
  return items
    .flatMap((item) => {
      const [name, path] = read(item)
      const order = rank(name, path, words)
      return order === undefined ? [] : [{ item, order }]
    })
    .sort((a, b) => a.order - b.order)
    .slice(0, SHOWN)
    .map(({ item }) => item)
}

export type JumpTargets = {
  headings: MarkdownTocItem[]
  group: MarkdownDocument[]
  others: MarkdownDocument[]
}

/** Without a query: the headings of the document, and the documents that it is read with. */
export function jumpTargets(
  query: string,
  headings: readonly MarkdownTocItem[],
  group: readonly MarkdownDocument[],
  all: readonly MarkdownDocument[]
): JumpTargets {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const inGroup = new Set(group.map(({ relativePath }) => relativePath))
  const read = ({ name, relativePath }: MarkdownDocument): [string, string] => [name, relativePath]
  return {
    headings: matching(headings, words, ({ title }) => [title, title]),
    group: matching(group, words, read),
    others:
      words.length === 0
        ? []
        : matching(
            all.filter(({ relativePath }) => !inGroup.has(relativePath)),
            words,
            read
          )
  }
}
