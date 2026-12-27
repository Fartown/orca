import type { Element, Nodes } from 'hast'
import { isSvgFilePath } from '../../../shared/file-preview/svg-document'
import { fenceLanguageNames } from '../../../shared/markdown-embed-blocks/diagram-embed-language'
import { isEmbedCode } from '../../../shared/markdown-embed-blocks/embed-language'
import type { DocumentBlock } from '../../../shared/markdown-embed-blocks/block-keys'

const languagesOf = (code: Element): string[] => fenceLanguageNames(code.properties.className)

/** The sources of the pages that run in a node of a document, and of the boards to move about and zoom. */
export function liveIn(node: Nodes): string[] {
  if (node.type !== 'element') {
    return node.type === 'root' ? node.children.flatMap(liveIn) : []
  }
  if (node.tagName === 'code') {
    return isEmbedCode(node) || languagesOf(node).includes('mermaid') ? [textOf(node)] : []
  }
  if (node.tagName === 'img') {
    const { src } = node.properties
    return typeof src === 'string' && isSvgFilePath(src) ? [src] : []
  }
  return node.children.flatMap(liveIn)
}

export const isLive = (node: Nodes): boolean => liveIn(node).length > 0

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

export function documentBlock(node: Element): DocumentBlock {
  const live = liveIn(node)
  const isLive = live.length > 0
  return {
    kind: kindOf(node),
    text: textOf(node),
    isLive,
    live: isLive ? live.join('\n') : undefined
  }
}
