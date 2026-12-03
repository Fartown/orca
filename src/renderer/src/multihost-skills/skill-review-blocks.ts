import { splitMarkdownTopLevelBlocks } from '@/components/comment-markdown/markdown-top-level-blocks'

type ReviewBlock = { line: number; text: string; kind: 'metadata' | 'markdown' | 'code' }

export function skillReviewBlocks(path: string, source: string): ReviewBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  if (!/\.(md|markdown|mdx)$/i.test(path)) {
    return lines.map((text, index) => ({ line: index + 1, text, kind: 'code' }))
  }
  const blocks: ReviewBlock[] = []
  let offset = 0
  if (/^\uFEFF?---[ \t]*$/.test(lines[0])) {
    const end = lines.findIndex((s, i) => i > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(s))
    if (end > 0) {
      offset = end + 1
      blocks.push({ line: 1, text: lines.slice(0, offset).join('\n'), kind: 'metadata' })
    }
  }
  while (offset < lines.length && !lines[offset].trim()) {
    offset++
  }
  if (offset < lines.length) {
    const body = lines.slice(offset).join('\n')
    for (const block of splitMarkdownTopLevelBlocks(body, null).blocks) {
      blocks.push({ kind: 'markdown', text: block.text, line: offset + block.line })
    }
  }
  return blocks
}
