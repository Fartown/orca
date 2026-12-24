import {
  fenceLanguageNames,
  markdownDiagramEmbedLanguage,
  type MarkdownDiagramEmbedLanguage
} from './diagram-embed-language'

export const HTML_BOX_LANGUAGE = 'html-box'

/** Every fence language shown as what it describes, besides Mermaid which upstream already draws. */
export type MarkdownEmbedLanguage = MarkdownDiagramEmbedLanguage | typeof HTML_BOX_LANGUAGE

export function markdownEmbedLanguage(
  language: string | null | undefined
): MarkdownEmbedLanguage | null {
  return language?.trim().toLowerCase() === HTML_BOX_LANGUAGE
    ? HTML_BOX_LANGUAGE
    : markdownDiagramEmbedLanguage(language)
}

export function markdownEmbedLanguageOfClass(className: unknown): MarkdownEmbedLanguage | null {
  for (const name of fenceLanguageNames(className)) {
    const language = markdownEmbedLanguage(name)
    if (language) {
      return language
    }
  }
  return null
}
