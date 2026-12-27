import type { Root, RootContent } from 'hast'
import { isPierreHighlightsReady } from '@/lib/syntax-highlighting/pierre-highlights-loader'
import { isMarkdownEmbedCode } from '@/markdown-embed-blocks/embed-fence'
import { previewNotes } from '@/markdown-embed-blocks/preview-pages'
import { yieldToEventLoop } from '../../../../../../shared/concurrency/event-loop-yield'
import { isClipboardTextByteLengthOverLimit } from '../../../../../../shared/clipboard/clipboard-text'
import {
  findTextMatchRanges,
  isTextSearchQueryTooLarge as isMarkdownPreviewSearchQueryTooLarge
} from '../../../../../../shared/text-search/text-match-ranges'
import {
  markdownPreviewBlockHasMath,
  parseMarkdownPreviewDocument,
  renderMarkdownPreviewBlock
} from './markdown-preview-document-tree'
import {
  countMarkdownPreviewNodes,
  isMarkdownPreviewBlockTooLarge
} from '../render-tree/markdown-preview-tree-content'
import { SEARCH_LINE_TAGS } from '../../../markdown-reader/find/search-lines'
import {
  LARGE_MARKDOWN_PREVIEW_MAX_BYTES,
  MARKDOWN_PREVIEW_VIEWPORT_MAX_NODES,
  MARKDOWN_PREVIEW_MAX_REQUESTED_BLOCKS,
  MARKDOWN_PREVIEW_MAX_SEARCH_MATCHES,
  MARKDOWN_PREVIEW_SEARCH_TEXT_MAX_BYTES,
  MARKDOWN_PREVIEW_SEARCH_TEXT_MAX_NODES,
  type MarkdownPreviewRenderedBlock,
  type MarkdownPreviewDocumentMatch
} from './markdown-preview-document-types'

function hasMermaidLabel(classes: string): boolean {
  return classes.includes('language-mermaid') || /^language-mermaid(?:,|$)/i.test(classes)
}

type SearchLine = { of: Root | RootContent; text: string }

/** The words of each line as one, as the search takes them from the text that is drawn. */
function collectLines(
  node: Root | RootContent,
  of: Root | RootContent,
  lines: SearchLine[]
): SearchLine[] {
  if (node.type === 'text') {
    const last = lines.at(-1)
    if (last?.of === of) {
      last.text += node.value
    } else {
      lines.push({ of, text: node.value })
    }
    return lines
  }
  if (
    node.type === 'element' &&
    (node.tagName === 'math' ||
      node.tagName === 'svg' ||
      (node.tagName === 'code' &&
        (hasMermaidLabel(node.properties.className?.toString() ?? '') ||
          isMarkdownEmbedCode(node))))
  ) {
    return lines
  }
  if ('children' in node) {
    const line = node.type === 'element' && SEARCH_LINE_TAGS.includes(node.tagName) ? node : of
    for (const child of node.children) {
      collectLines(child, line, lines)
    }
  }
  return lines
}

function hasPreCode(node: Root | Root['children'][number]): boolean {
  if (node.type !== 'element') {
    return false
  }
  if (node.tagName === 'pre') {
    return node.children.some((child) => child.type === 'element' && child.tagName === 'code')
  }
  return node.children.some(hasPreCode)
}

export class MarkdownPreviewDocumentEngine {
  private tree: Root | null = null
  private readonly cache = new Map<number, MarkdownPreviewRenderedBlock>()
  private readonly searchText = new Map<number, string[]>()
  private searchTextBytes = 0
  private searchTextNodes = 0
  private searchIndexFailed = false
  private searchRevision = 0

  load(content: string) {
    this.searchRevision += 1
    this.tree = null
    this.cache.clear()
    this.searchText.clear()
    this.searchTextBytes = 0
    this.searchTextNodes = 0
    this.searchIndexFailed = false
    if (isClipboardTextByteLengthOverLimit(content, LARGE_MARKDOWN_PREVIEW_MAX_BYTES)) {
      throw new Error('Document exceeds the preview size limit.')
    }
    const { tree, document } = parseMarkdownPreviewDocument(content)
    this.tree = tree
    return { ...document, ...previewNotes(tree) }
  }

  private render(index: number): MarkdownPreviewRenderedBlock {
    const existing = this.cache.get(index)
    if (existing) {
      this.cache.delete(index)
      this.cache.set(index, existing)
      return existing
    }
    const block = this.compile(index)
    const source = this.tree?.children[index]
    if (isPierreHighlightsReady() || !source || !hasPreCode(source)) {
      this.cache.set(index, block)
    }
    while (this.cache.size > 64) {
      const oldest = this.cache.keys().next().value
      if (oldest !== undefined) {
        this.cache.delete(oldest)
      }
    }
    return block
  }

  private compile(index: number): MarkdownPreviewRenderedBlock {
    const node = this.tree?.children[index]
    if (!node) {
      throw new Error('Invalid preview block.')
    }
    const block = renderMarkdownPreviewBlock(node, index)
    if (block.oversized) {
      block.tree = { type: 'root', children: [] }
    }
    return block
  }

  private searchableText(index: number): string[] {
    const existing = this.searchText.get(index)
    if (existing) {
      return existing
    }
    let values: string[] = []
    // Searching must not evict or reorder the viewport's rendered-block cache.
    const source = this.tree?.children[index]
    if (!source) {
      throw new Error('Invalid preview block.')
    }
    if (!isMarkdownPreviewBlockTooLarge(source)) {
      const drawn = markdownPreviewBlockHasMath(source)
        ? (this.cache.get(index) ?? this.compile(index)).tree
        : source
      values = collectLines(drawn, drawn, [])
        .map(({ text }) => text.replace(/\s/g, ' '))
        .filter((text) => text.trim())
    }
    const bytes = values.reduce((total, value) => total + value.length * 2, 0)
    if (
      this.searchTextBytes + bytes > MARKDOWN_PREVIEW_SEARCH_TEXT_MAX_BYTES ||
      this.searchTextNodes + values.length > MARKDOWN_PREVIEW_SEARCH_TEXT_MAX_NODES
    ) {
      this.searchIndexFailed = true
      throw new Error('Document exceeds the preview search limit.')
    }
    this.searchText.set(index, values)
    this.searchTextBytes += bytes
    this.searchTextNodes += values.length
    return values
  }

  cancelSearch(): void {
    this.searchRevision += 1
  }

  hasCodeBlocks(indices: number[]): boolean {
    return indices.some((index) => {
      const node = this.tree?.children[index]
      return node ? hasPreCode(node) : false
    })
  }

  blocks(indices: number[]): MarkdownPreviewRenderedBlock[] {
    if (
      indices.length > MARKDOWN_PREVIEW_MAX_REQUESTED_BLOCKS ||
      indices.some(
        (index) =>
          !Number.isInteger(index) || index < 0 || index >= (this.tree?.children.length ?? 0)
      )
    ) {
      throw new Error('Invalid preview viewport.')
    }
    let remaining = MARKDOWN_PREVIEW_VIEWPORT_MAX_NODES
    return [...new Set(indices)].map((index) => {
      const block = this.render(index)
      const count = countMarkdownPreviewNodes(block.tree, remaining)
      if (count > remaining) {
        return { index, tree: { type: 'root' as const, children: [] }, oversized: true }
      }
      remaining -= count
      return block
    })
  }

  async search(
    query: string
  ): Promise<{ matches: MarkdownPreviewDocumentMatch[]; truncated: boolean } | null> {
    const revision = ++this.searchRevision
    const matches: MarkdownPreviewDocumentMatch[] = []
    if (!query || isMarkdownPreviewSearchQueryTooLarge(query)) {
      return { matches, truncated: false }
    }
    if (this.searchIndexFailed) {
      throw new Error('Document exceeds the preview search limit.')
    }
    const words = query.replace(/\s/g, ' ')
    for (let blockIndex = 0; blockIndex < (this.tree?.children.length ?? 0); blockIndex += 1) {
      if (revision !== this.searchRevision) {
        return null
      }
      const values = this.searchableText(blockIndex)
      let occurrence = 0
      for (const value of values) {
        for (const _range of findTextMatchRanges(value, words, { foldFinalSigma: true })) {
          if (matches.length >= MARKDOWN_PREVIEW_MAX_SEARCH_MATCHES) {
            return { matches, truncated: true }
          }
          matches.push({ block: blockIndex, occurrence: occurrence++ })
        }
      }
      if (blockIndex % 16 === 15) {
        await yieldToEventLoop()
      }
    }
    return revision === this.searchRevision ? { matches, truncated: false } : null
  }
}
