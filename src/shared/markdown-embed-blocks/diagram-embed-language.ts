/** Fence languages drawn as a picture, besides Mermaid which upstream already draws. */
export type MarkdownDiagramEmbedLanguage = 'svg' | 'plantuml'

const LANGUAGES: Record<string, MarkdownDiagramEmbedLanguage> = {
  svg: 'svg',
  plantuml: 'plantuml',
  puml: 'plantuml'
}

export function markdownDiagramEmbedLanguage(
  language: string | null | undefined
): MarkdownDiagramEmbedLanguage | null {
  return LANGUAGES[language?.trim().toLowerCase() ?? ''] ?? null
}

/** Reads the language from a code element's `language-xxx` class, as a string or a hast class list. */
export function markdownDiagramEmbedLanguageOfClass(
  className: unknown
): MarkdownDiagramEmbedLanguage | null {
  const names = Array.isArray(className)
    ? className
    : typeof className === 'string'
      ? className.split(/\s+/)
      : []
  for (const name of names) {
    const language =
      typeof name === 'string' && name.startsWith('language-')
        ? markdownDiagramEmbedLanguage(name.slice('language-'.length))
        : null
    if (language) {
      return language
    }
  }
  return null
}
