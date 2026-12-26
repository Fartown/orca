import { parse } from 'yaml'
import { extractFrontMatter } from '../../../../../shared/markdown/markdown-front-matter'
import { markdownFrontMatterInner } from '../../editor/markdown/source-scanning/markdown-frontmatter'

export type DocumentProperties = {
  /** The block as it is written, for one that is not a list of names and values. */
  source: string
  entries: [name: string, value: string][] | null
}

function shown(value: unknown): string {
  if (value === null || value === undefined) {
    return ''
  }
  if (Array.isArray(value)) {
    return value.map(shown).join(', ')
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

export function documentProperties(content: string): DocumentProperties | null {
  const frontMatter = extractFrontMatter(content)
  if (!frontMatter) {
    return null
  }
  const source = markdownFrontMatterInner(frontMatter) ?? ''
  if (!source.trim()) {
    return null
  }
  try {
    // Dates stay as they are written.
    const value: unknown = frontMatter.raw.includes('+++')
      ? null
      : parse(source, { schema: 'core' })
    return {
      source,
      entries:
        value !== null && typeof value === 'object' && !Array.isArray(value)
          ? Object.entries(value).map(([name, one]) => [name, shown(one)])
          : null
    }
  } catch {
    return { source, entries: null }
  }
}
