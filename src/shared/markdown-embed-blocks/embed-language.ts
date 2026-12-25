import type { Nodes } from 'hast'
import { fenceLanguageNames, markdownDiagramEmbedLanguage } from './diagram-embed-language'
import {
  EMBED_IN_FEISHU_LANGUAGE,
  EMPTY_EMBED_LANGUAGE,
  languageOfEmbedFile
} from './embed-tag-code'

export const HTML_BOX_LANGUAGE = 'html-box'

/** The name of a code block's language when it is shown as what it describes, besides Mermaid. */
export function markdownEmbedLanguage(language: string | null | undefined): string | null {
  const name = language?.trim().toLowerCase() ?? ''
  return name === HTML_BOX_LANGUAGE ||
    name === EMBED_IN_FEISHU_LANGUAGE ||
    name === EMPTY_EMBED_LANGUAGE ||
    languageOfEmbedFile(name) !== null
    ? name
    : markdownDiagramEmbedLanguage(name)
}

export function markdownEmbedLanguageOfClass(className: unknown): string | null {
  for (const name of fenceLanguageNames(className)) {
    const language = markdownEmbedLanguage(name)
    if (language) {
      return language
    }
  }
  return null
}

/** Whether a node of rendered Markdown is code that is shown as a page that runs. */
export function isWebPageCode(node: Nodes): boolean {
  const language =
    node.type === 'element' && node.tagName === 'code'
      ? markdownEmbedLanguageOfClass(node.properties.className)
      : null
  return language !== null && (languageOfEmbedFile(language) ?? language) === HTML_BOX_LANGUAGE
}

/** Whether a node of rendered Markdown is code that is shown as what it describes. */
export const isEmbedCode = (node: Nodes): boolean =>
  node.type === 'element' &&
  node.tagName === 'code' &&
  markdownEmbedLanguageOfClass(node.properties.className) !== null
