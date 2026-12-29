import type { Nodes } from 'mdast'
import remarkCjkFriendly from 'remark-cjk-friendly/parseOnly'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { editedPassages } from '#shared/markdown-review-anchor-recovery/edited-passage'
import type { ArtifactShareCommentAnchorContext } from './artifact-share-comments-contract'
import {
  markdownSpanDigest,
  markdownSpanMatches,
  markdownTextDigest
} from '../markdown-review-anchor-recovery/markdown-span'

type Anchor = { quote: string; anchorContext?: ArtifactShareCommentAnchorContext }
type Lines = { startLine: number; endLine: number }
type Result =
  | Lines
  | {
      reason:
        | 'ambiguous'
        | 'changed'
        | 'legacy'
        | 'no-static-match'
        | 'too-large'
        | 'timeout'
        | 'unreadable'
      /** Where the text is with small edits, when there is one such place. */
      edited?: Lines
    }
type Block = { start: number; end: number; heading: string; isTable: boolean; digest?: string }
type MarkdownEvidence = NonNullable<ArtifactShareCommentAnchorContext['markdown']>
type Run = { start: number; line: number; block: number }

/** As the pages that show the text read it. */
export const markdownSourceParser = unified()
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
      blocks.push({ start, end: text.length, heading, isTable: node.type === 'table' })
      space = true
    }
  }
  visit(markdownSourceParser.parse(source), 0)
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

/** Finds the text of a comment again when a few of its words, or only those around it, changed. */
function editedLinesIn(
  { text, runs, blocks }: ReturnType<typeof indexMarkdown>,
  digest: (index: number) => string | undefined
): (
  quote: string,
  heading: string,
  evidence: MarkdownEvidence
) => Lines | { edited: Lines } | undefined {
  /** The blocks a comment can be in now: those between its neighbors, else those under its heading. */
  function blocksFor(
    heading: string,
    { before, after, block, digest: saved }: MarkdownEvidence
  ): Block[] {
    const places = (wanted: string | undefined): number[] =>
      wanted ? blocks.flatMap((_, i) => (digest(i) === wanted ? [i] : [])) : []
    const [[left, anotherLeft], [right, anotherRight]] = [places(before), places(after)]
    const isBetween =
      left !== undefined &&
      right !== undefined &&
      anotherLeft === undefined &&
      anotherRight === undefined &&
      (right === left + 1 || (right === left + 2 && block === saved))
    if (isBetween) {
      return blocks.slice(left + 1, right)
    }
    // What was next to it and still is the same is not it, however alike.
    return blocks.filter(
      (one, i) =>
        one.heading.toLowerCase() === heading.toLowerCase() &&
        digest(i) !== before &&
        digest(i) !== after
    )
  }
  return (quote, heading, evidence) => {
    const [passage, another] = editedPassages(
      text,
      blocksFor(heading, evidence),
      quote,
      evidence.block === evidence.digest
    )
    const first = passage && runAt(runs, passage.start)
    const last = passage && runAt(runs, passage.end - 1)
    if (!first || !last || another) {
      return undefined
    }
    const lines = { startLine: first.line, endLine: last.line }
    // Only what is around the words changed.
    const isSame = first.block === last.block && text.slice(passage.start, passage.end) === quote
    return isSame ? lines : { edited: lines }
  }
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
  function blockDigest(block: Block) {
    return (block.digest ??= markdownTextDigest(text.slice(block.start, block.end)))
  }
  function digest(i: number) {
    const block = blocks[i]
    return block && blockDigest(block)
  }
  const editedLines = editedLinesIn(index, digest)
  return ({ quote: excerpt, anchorContext }): Result => {
    const { prefix = '', suffix = '', heading = '', markdown } = anchorContext ?? {}
    if (markdown?.ambiguousAtCapture) {
      return { reason: 'ambiguous' }
    }
    const quote = normalize(excerpt)
    const length = markdown?.length ?? quote.length
    if (!quote || (!markdown && (excerpt.length >= 2000 || !(prefix || suffix)))) {
      return { reason: 'legacy' }
    }
    const before = normalize(prefix)
    const after = normalize(suffix)
    let found: Result | undefined
    let nearly: Result | 'several' | undefined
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
        (markdown && markdownTextDigest(selected) !== markdown.digest)
      ) {
        continue
      }
      complete++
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
      const crossBlock = first.block !== last.block
      if (markdown?.block || markdown?.span) {
        const block = crossBlock
          ? markdownTextDigest(text.slice(initial.start, final.end))
          : blockDigest(initial)
        const span = markdown.span
          ? markdownSpanDigest(
              at - initial.start,
              end - final.start,
              blocks.slice(first.block, last.block + 1).map(blockDigest)
            )
          : undefined
        if (
          !markdownSpanMatches(markdown, {
            block,
            span,
            crossBlock,
            truncated: length > quote.length,
            before: digest(first.block - 1),
            after: digest(last.block + 1),
            prefixMatches: !!before && left,
            suffixMatches: !!after && right
          })
        ) {
          continue
        }
      }
      const sameNeighbors =
        markdown?.before === digest(first.block - 1) && markdown?.after === digest(last.block + 1)
      const neighbors = (markdown?.before || markdown?.after) && sameNeighbors
      const context = (before || after) && left && right
      if (!markdown?.block && !context && !neighbors) {
        continue
      }
      // Short text can match even when the original neighboring blocks disappeared.
      if (markdown?.repeated && !(markdown.span && markdown.repeatedInBlockOnly && !crossBlock)) {
        const legacyHeading =
          !markdown.before &&
          !markdown.after &&
          heading &&
          markdown.block &&
          before.length > at - initial.start &&
          after.length > final.end - end
        if (
          !context ||
          (!sameNeighbors && !legacyHeading) ||
          (!before && at !== 0) ||
          (!after && end !== text.length)
        ) {
          // An excerpt reaches past the next block, where a change says nothing about this one.
          const isBetweenTheSame = sameNeighbors && markdown.before && markdown.after
          if (isBetweenTheSame && ((before && left) || (after && right))) {
            nearly = nearly ? 'several' : { startLine: first.line, endLine: last.line }
          }
          continue
        }
      }
      if (found) {
        return { reason: 'ambiguous' }
      }
      found = { startLine: first.line, endLine: last.line }
    }
    if (found) {
      return found
    }
    if (nearly && nearly !== 'several') {
      return nearly
    }
    const now =
      markdown && !markdown.repeated && length === quote.length
        ? editedLines(quote, normalize(heading), markdown)
        : undefined
    if (now && 'startLine' in now) {
      return now
    }
    return {
      ...now,
      reason:
        markdown?.repeated || complete > 1
          ? 'ambiguous'
          : candidates
            ? 'changed'
            : 'no-static-match'
    }
  }
}
