import { extractFrontMatter } from '../markdown/markdown-front-matter'

/** The line of the title that a document starts with, or null for one that starts with something else. */
export function titleLine(content: string): number | null {
  const frontMatter = extractFrontMatter(content)
  const before = frontMatter ? frontMatter.raw.split('\n').length - 1 : 0
  const lines = (frontMatter?.body ?? content).split('\n', 60)
  let at = 0
  let isInComment = false
  for (; at < lines.length; at++) {
    const line = lines[at]!.trim()
    isInComment ||= line.startsWith('<!--')
    if (!isInComment && line !== '') {
      break
    }
    isInComment &&= !line.includes('-->')
  }
  if (at === lines.length) {
    return null
  }
  const isTitle = /^\uFEFF? {0,3}#(?:\s|$)/.test(lines[at]!) || /^=+\s*$/.test(lines[at + 1] ?? '')
  return isTitle ? before + at + 1 : null
}

/** The words of that line, without how they are marked up. */
export function documentTitle(content: string): string | null {
  const line = titleLine(content)
  if (line === null) {
    return null
  }
  const title = content
    .split('\n', line)
    .at(-1)!
    .replace(/^\uFEFF?\s*#?\s+|^\uFEFF/, '')
    .replace(/\s+#+\s*$/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])([*_])([^*_]+)\2(?![\w*])/g, '$1$3')
    .trim()
  return title || null
}
