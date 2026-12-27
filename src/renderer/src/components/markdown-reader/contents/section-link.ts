import { getMarkdownDocLinkAnchor } from '../../editor/markdown/documents/markdown-doc-links'

const NOT_IN_A_LINK = /[[\]|\r\n]/

/** A link that opens the section from any document of the workspace, and that an agent can read as a path. */
export function sectionLink(
  relativePath: string,
  { id, title }: { id: string; title: string }
): string {
  // The second of two headings with the same words is only told apart by its id.
  const heading = getMarkdownDocLinkAnchor(title) === id && !NOT_IN_A_LINK.test(title) ? title : id
  const link = `${relativePath}#${heading}`
  return NOT_IN_A_LINK.test(relativePath) ? link : `[[${link}]]`
}
