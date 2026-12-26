import type { MarkdownTocItem } from '../../editor/markdown/navigation/markdown-table-of-contents'
import { titleLine } from '../document-info/title-line'
import type { ReaderView } from '../reader-session'

/** The headings of a document without its title, which is above its text; null until a long one is read. */
export function listedContents(
  { contents, isRead }: Pick<ReaderView, 'contents' | 'isRead'>,
  content: string
): MarkdownTocItem[] | null {
  const [first, ...rest] = contents
  if (!isRead) {
    return null
  }
  return first && titleLine(content) !== null ? [...first.children, ...rest] : contents
}
