import type { Node } from '@tiptap/pm/model'
import { replaceMarkdownEmbedTags } from '../../../../shared/markdown-embed-blocks/embed-tag'

const TABLE = /^\s*<table[\s>][^]*<\/table\s*>/i
/** What is shown on lines of its own, or in cells of its own. */
const APART = 'td, th, p, li, div, h1, h2, h3, h4, h5, h6, pre, br, callout'
const NO_TEXT = 'style, script'

/** Whether `node` is a table written as HTML, as one with merged cells or lists in it has to be. */
export const isHtmlTable = ({ attrs }: Node): boolean => TABLE.test(String(attrs.value))

/** Whether `element` is in such a table, which is drawn as a whole: the document knows none of it. */
export const isInHtmlTable = (element: Element): boolean =>
  element.closest('[data-html-table]') !== null

const texts = new WeakMap<Node, string>()

/** What can be read in the table `node` is. */
export function htmlTableText(node: Node): string {
  const known = texts.get(node)
  if (known !== undefined) {
    return known
  }
  const html = replaceMarkdownEmbedTags(String(node.attrs.value), () => '<br>')
  const { body } = new DOMParser().parseFromString(html.replace(/\s+/g, ' '), 'text/html')
  body.querySelectorAll(NO_TEXT).forEach((each) => each.remove())
  body.querySelectorAll(APART).forEach((each) => {
    each.prepend('\n')
    each.append('\n')
  })
  const text = body.textContent
  texts.set(node, text)
  return text
}
