import type { Node } from '@tiptap/pm/model'
import {
  HTML_BOX_LANGUAGE,
  markdownEmbedLanguage
} from '../../../../shared/markdown-embed-blocks/embed-language'
import { readRichEmbedTag } from './RichEmbedTag'

/** Whether the text at `position` is the source of a block that the editor shows instead of it. */
export function isHiddenEmbedSource(document: Node, position: number): boolean {
  const { parent, nodeAfter } = document.resolve(position)
  return (
    markdownEmbedLanguage(parent.attrs.language) === HTML_BOX_LANGUAGE ||
    (nodeAfter !== null && readRichEmbedTag(nodeAfter) !== null)
  )
}
