import type { MarkdownTocItem } from '../../editor/markdown/navigation/markdown-table-of-contents'

export const flatHeadings = (items: readonly MarkdownTocItem[]): MarkdownTocItem[] =>
  items.flatMap((item) => [item, ...flatHeadings(item.children)])
