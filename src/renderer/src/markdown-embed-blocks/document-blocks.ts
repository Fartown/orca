import type { Element, Nodes } from 'hast'
import { isSvgFilePath } from '../../../shared/file-preview/svg-document'
import { fenceLanguageNames } from '../../../shared/markdown-embed-blocks/diagram-embed-language'
import { isEmbedCode } from '../../../shared/markdown-embed-blocks/embed-language'
import type { DocumentBlock } from '../../../shared/markdown-embed-blocks/block-keys'

const languagesOf = (code: Element): string[] => fenceLanguageNames(code.properties.className)

/** Whether there is a page that runs in a node of a document, or a board to move about and zoom. */
export function isLive(node: Nodes): boolean {
  if (node.type !== 'element') {
    return node.type === 'root' && node.children.some(isLive)
  }
  if (node.tagName === 'code') {
    return isEmbedCode(node) || languagesOf(node).includes('mermaid')
  }
  if (node.tagName === 'img') {
    return typeof node.properties.src === 'string' && isSvgFilePath(node.properties.src)
  }
  return node.children.some(isLive)
}

/** What an element is, down to the language of a code block. */
export function kindOf(node: Element): string {
  const code = node.tagName === 'pre' ? node.children[0] : undefined
  return [node.tagName, ...(code?.type === 'element' ? languagesOf(code) : [])].join(' ')
}

function textOf(node: Nodes): string {
  if (node.type === 'text') {
    return node.value
  }
  if (node.type === 'element' && node.tagName === 'img') {
    return String(node.properties.src)
  }
  return 'children' in node ? node.children.map(textOf).join('') : ''
}

export const documentBlock = (node: Element): DocumentBlock => ({
  kind: kindOf(node),
  text: textOf(node),
  isLive: isLive(node)
})
