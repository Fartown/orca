import { markdownDiagramEmbedLanguage } from './diagram-embed-language'
import { decodeHtmlEntities } from '../text/html-entities'
import type { MarkdownEmbedTag } from './embed-tag'

/** What a tag says as a code block: the language that decides how it is shown, and its text. */
export type MarkdownEmbedTagCode = { language: string; value: string }

const FILE_LANGUAGE = 'embed-file-'
/** The tag names a block that is still in Feishu; its text is the tag as it was written. */
export const EMBED_IN_FEISHU_LANGUAGE = 'embed-in-feishu'
/** The same for a block nothing was put into yet. */
export const EMPTY_EMBED_LANGUAGE = 'embed-empty'

/** An image beside the document, as Feishu's Markdown writes it, by its path alone. */
export const unmarkedImagePath = (path: string): string => path.replace(/^@(?=\.\.?\/)/, '')

/** The language whose block shows the file its text names. */
export const embedFileLanguage = (language: string): string => FILE_LANGUAGE + language

/** The language of the named file's content, or null when the block holds its own. */
export function languageOfEmbedFile(language: string): string | null {
  return language.startsWith(FILE_LANGUAGE) ? language.slice(FILE_LANGUAGE.length) : null
}

function drawingLanguage(type: string, content: string, path: string): string {
  const name = type.trim().toLowerCase()
  if (name && name !== 'blank') {
    return markdownDiagramEmbedLanguage(name) ?? name.replace(/[^\w-]+/g, '-')
  }
  if (
    content ? /^<(?:svg|\?xml|!)/i.test(content) : !/\.(?:mmd|mermaid|puml|plantuml)$/i.test(path)
  ) {
    return 'svg'
  }
  return content.startsWith('@start') || /\.(?:puml|plantuml)$/i.test(path) ? 'plantuml' : 'mermaid'
}

/** Text between tags is usually indented with them; in a diagram's source indentation can matter. */
function dedent(text: string): string {
  const lines = text
    .replace(/^(?:[ \t]*\r?\n)+/, '')
    .trimEnd()
    .split('\n')
  const indents = lines.flatMap((line) =>
    line.trim() ? [/^[ \t]*/.exec(line)?.[0].length ?? 0] : []
  )
  const indent = Math.min(...indents)
  return lines.map((line) => line.slice(indent)).join('\n')
}

/** Markup is taken as it is; anything else, and markup that was escaped, is text of the element. */
function writtenContent(content: string): string {
  const text = content.trim()
  return text.startsWith('<') ? text : decodeHtmlEntities(dedent(content))
}

export function markdownEmbedTagCode(tag: MarkdownEmbedTag, written: string): MarkdownEmbedTagCode {
  const { attributes } = tag
  const content = writtenContent(tag.content)
  // `@` marks a file for Feishu's command line; the path itself starts after it.
  const path = (attributes.get('path') ?? '').trim().replace(/^@/, '')
  const language =
    tag.name === 'html5-block'
      ? 'html-box'
      : drawingLanguage(attributes.get('type') ?? '', content, path)
  if (content) {
    return { language, value: content }
  }
  if (path) {
    return { language: embedFileLanguage(language), value: path }
  }
  const reference = attributes.get('data-ref') || attributes.get('token') || attributes.get('src')
  return { language: reference ? EMBED_IN_FEISHU_LANGUAGE : EMPTY_EMBED_LANGUAGE, value: written }
}
