import type { Nodes } from 'mdast'
import remarkCjkFriendly from 'remark-cjk-friendly/parseOnly'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { ArtifactShareCommentAnchorContext } from './artifact-share-comments-contract'
import { fingerprintPayload } from './html-fingerprint'

type Anchor = { quote: string; anchorContext?: ArtifactShareCommentAnchorContext }
type Result =
  | { startLine: number; endLine: number }
  | {
      reason:
        | 'ambiguous'
        | 'changed'
        | 'legacy'
        | 'no-static-match'
        | 'too-large'
        | 'timeout'
        | 'unreadable'
    }
type Block = { start: number; end: number; heading: string; digest?: string }
type Run = { start: number; line: number; block: number }

const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkCjkFriendly)
  .use(remarkFrontmatter, ['yaml', 'toml'])
  .use(remarkMath, { singleDollarTextMath: false })

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

// Parse syntax only. Link destinations, image descriptions and generated output are not selected text.
function indexMarkdown(source: string, deadline: number) {
  const blocks: Block[] = []
  const runs: Run[] = []
  let heading = ''
  let text = ''
  let space = false
  let nodes = 0
  let rawEnd: string | undefined

  function append(value: string, line: number): void {
    const content = normalize(value)
    if (!content) {
      space ||= !!value
      return
    }
    if (text && (space || /^\s/.test(value))) {
      text += ' '
    }
    runs.push({ start: text.length, line, block: blocks.length })
    text += content
    space = /\s$/.test(value)
  }

  function visit(node: Nodes, depth: number): void {
    if (++nodes > 100_000 || depth > 128 || Date.now() >= deadline) {
      throw new RangeError('Markdown source budget exceeded')
    }
    const block = ['heading', 'paragraph', 'table', 'code'].includes(node.type)
    const first = runs.length
    space ||= block || node.type === 'tableCell' || node.type === 'break'
    if (node.type === 'html') {
      // A raw wrapper can contain Markdown paragraphs, including collapsed details.
      const value = node.value.trim().toLowerCase()
      const open = /^<([a-z][\w-]*)\b/.exec(value)?.[1]
      if (open && !rawEnd && !/^(br|hr|img|input|wbr)$/.test(open) && !value.endsWith('/>')) {
        rawEnd = `</${open}>`
      }
      if (rawEnd && value.includes(rawEnd)) {
        rawEnd = undefined
      }
      text += '\0'
      return
    }
    if (node.type === 'text' || node.type === 'inlineCode' || node.type === 'code') {
      const pos = node.position
      if (rawEnd || !pos || (node.type === 'code' && node.lang === 'mermaid')) {
        text += '\0'
        return
      }
      const rows = node.value.split(/\r\n?|\n/)
      const multi = pos.start.line !== pos.end.line
      if (node.type !== 'code' && multi && rows.length !== pos.end.line - pos.start.line + 1) {
        // Decoded entity line feeds must not masquerade as physical newlines.
        text += '\0'
        return
      }
      const fenced =
        node.type === 'code' &&
        /^[\x60~]{3}/.test(source.slice(pos.start.offset, (pos.start.offset ?? 0) + 3))
      for (const [i, row] of rows.entries()) {
        space ||= i > 0
        append(row, pos.start.line + Number(fenced) + (multi ? i : 0))
      }
    } else if (
      ['footnoteDefinition', 'footnoteReference', 'math', 'inlineMath'].includes(node.type)
    ) {
      // Keep an unmatchable boundary so quotes never join across unverified content.
      text += '\0'
      return
    } else if ('children' in node) {
      for (const child of node.children) {
        visit(child, depth + 1)
      }
    }
    if (block && first < runs.length) {
      const start = runs[first]!.start
      if (node.type === 'heading') {
        heading = text.slice(start, start + 160).trim()
      }
      blocks.push({ start, end: text.length, heading })
      space = true
    }
  }
  visit(parser.parse(source), 0)
  return { text, runs, blocks }
}

function runAt(runs: Run[], position: number): Run | undefined {
  let low = 0
  let high = runs.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (runs[mid]!.start <= position) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return runs[low - 1]
}

export function createMarkdownSourceVerifier(
  source: string,
  deadline = Infinity
): (anchor: Anchor) => Result {
  // Limit input before remark allocates its syntax tree, especially for dense GFM tables.
  if (source.length > 1024 * 1024 || source.split(/\r\n?|\n/, 25_001).length > 25_000) {
    return () => ({ reason: 'too-large' })
  }
  let index: ReturnType<typeof indexMarkdown>
  try {
    index = indexMarkdown(source, deadline)
  } catch (e) {
    return () => ({
      reason:
        Date.now() >= deadline ? 'timeout' : e instanceof RangeError ? 'too-large' : 'unreadable'
    })
  }
  const { text, runs, blocks } = index
  function digest(i: number) {
    const block = blocks[i]
    return block
      ? (block.digest ??= fingerprintPayload(text.slice(block.start, block.end)))
      : undefined
  }
  return ({ quote: excerpt, anchorContext }): Result => {
    const { prefix = '', suffix = '', heading = '', markdown } = anchorContext ?? {}
    const quote = normalize(excerpt)
    const length = markdown?.length ?? quote.length
    if (!quote || (!markdown && (excerpt.length >= 2000 || !(prefix || suffix)))) {
      return { reason: 'legacy' }
    }
    const before = normalize(prefix)
    const after = normalize(suffix)
    let found: Result | undefined
    let candidates = 0
    let complete = 0
    for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) {
      if (Date.now() >= deadline) {
        return { reason: 'timeout' }
      }
      if (++candidates > 2048 || candidates * length > 8_000_000) {
        return { reason: 'ambiguous' }
      }
      const end = at + length
      if (length < quote.length || end > text.length) {
        break
      }
      const first = runAt(runs, at)
      const last = runAt(runs, end - 1)
      if (!first || !last) {
        continue
      }
      const initial = blocks[first.block]!
      const final = blocks[last.block]!
      if (heading && initial.heading !== normalize(heading)) {
        continue
      }
      const selected = text.slice(at, end)
      if (
        selected.includes('\0') ||
        (markdown && fingerprintPayload(selected) !== markdown.digest)
      ) {
        continue
      }
      complete++
      if (markdown?.block) {
        const block =
          first.block === last.block
            ? digest(first.block)
            : fingerprintPayload(text.slice(initial.start, final.end))
        if (block !== markdown.block) {
          continue
        }
      }
      const left =
        !before ||
        text
          .slice(Math.max(0, at - before.length - 1), at)
          .trimEnd()
          .endsWith(before)
      const right =
        !after ||
        text
          .slice(end, end + after.length + 1)
          .trimStart()
          .startsWith(after)
      const neighbors =
        (markdown?.before || markdown?.after) &&
        markdown.before === digest(first.block - 1) &&
        markdown.after === digest(last.block + 1)
      const context = (before || after) && left && right
      if (!markdown?.block && !context && !neighbors) {
        continue
      }
      // Both excerpts can fit entirely inside an identical surviving paragraph.
      const outside = before.length > at - initial.start || after.length > final.end - end
      if (markdown?.repeated && (!context || !(outside || neighbors))) {
        continue
      }
      if (found) {
        return { reason: 'ambiguous' }
      }
      found = { startLine: first.line, endLine: last.line }
    }
    if (found) {
      return found
    }
    return {
      reason:
        markdown?.repeated || complete > 1
          ? 'ambiguous'
          : candidates
            ? 'changed'
            : 'no-static-match'
    }
  }
}
