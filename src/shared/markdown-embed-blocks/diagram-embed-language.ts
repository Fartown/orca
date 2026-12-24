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

/** The names a code element's `language-xxx` classes give, from a string or a hast class list. */
export function fenceLanguageNames(className: unknown): string[] {
  const names = Array.isArray(className)
    ? className
    : typeof className === 'string'
      ? className.split(/\s+/)
      : []
  return names.flatMap((name) =>
    typeof name === 'string' && name.startsWith('language-') ? [name.slice('language-'.length)] : []
  )
}

export function markdownDiagramEmbedLanguageOfClass(
  className: unknown
): MarkdownDiagramEmbedLanguage | null {
  for (const name of fenceLanguageNames(className)) {
    const language = markdownDiagramEmbedLanguage(name)
    if (language) {
      return language
    }
  }
  return null
}
