import { describe, expect, it } from 'vitest'
import {
  resolveMarkdownReviewAnchor,
  type MarkdownAnchorBlock
} from './markdown-review-anchor-matcher'

const DOC_BLOCKS: MarkdownAnchorBlock[] = [
  { startLine: 1, endLine: 1, text: '1. 发版与回滚顺序', headingText: '1. 发版与回滚顺序' },
  {
    startLine: 3,
    endLine: 3,
    text: 'Web 由 model3d_enabled 控制入口显隐，并在 CN PPE 完成实测。'
  },
  {
    startLine: 5,
    endLine: 5,
    text: 'CLI 发现走 model3d_enabled，硬传参数直调不拦，靠版本门槛控制。'
  },
  {
    startLine: 8,
    endLine: 8,
    text: '2. 上线前必须清零的依赖',
    headingText: '2. 上线前必须清零的依赖'
  },
  {
    startLine: 10,
    endLine: 10,
    text: '紧急止损须先摘除 Worker 工具再关 model3d_enabled，避免线上异常。'
  }
]

describe('resolveMarkdownReviewAnchor', () => {
  it('disambiguates repeated quotes with prefix and suffix context even within the same block', () => {
    const blocks: MarkdownAnchorBlock[] = [
      {
        startLine: 3,
        endLine: 3,
        text: '评论定位要准：第一个评论在这里，第二个评论在那里。'
      }
    ]
    const result = resolveMarkdownReviewAnchor(blocks, {
      startLine: 3,
      endLine: 3,
      quote: '评论',
      anchorContext: {
        prefix: '第一个评论在这里，第二个',
        suffix: '在那里。'
      }
    })
    expect(result).toEqual({
      kind: 'exact',
      blockIndex: 0,
      segments: [{ blockIndex: 0, start: 19, end: 21 }]
    })
  })

  it('chooses the moved candidate nearest to the original line for legacy comments without context', () => {
    const result = resolveMarkdownReviewAnchor(DOC_BLOCKS, {
      endLine: 12,
      quote: 'model3d_enabled'
    })
    expect(result.kind).toBe('exact')
    if (result.kind === 'exact') {
      expect(result.blockIndex).toBe(4)
    }
  })

  it('fuzzy-relocates a partially edited sentence that also shifted down', () => {
    const edited: MarkdownAnchorBlock[] = [
      { startLine: 1, endLine: 1, text: '0. 新增摘要', headingText: '0. 新增摘要' },
      { startLine: 3, endLine: 3, text: '这里是新插入的背景说明段落。' },
      { startLine: 6, endLine: 6, text: '1. 发版与回滚顺序', headingText: '1. 发版与回滚顺序' },
      {
        startLine: 8,
        endLine: 8,
        text: 'CLI 发现走 model3d_enabled，硬传参数直调目前不拦，改靠 cli_min_version 延后发包控制。'
      }
    ]
    const result = resolveMarkdownReviewAnchor(edited, {
      endLine: 5,
      quote: 'CLI 发现走 model3d_enabled，硬传参数直调不拦，靠版本门槛控制。'
    })
    expect(result.kind).toBe('fuzzy')
    if (result.kind === 'fuzzy') {
      expect(result.blockIndex).toBe(3)
      expect(result.score).toBeGreaterThanOrEqual(0.52)
    }
  })

  it('pinches an in-place rewritten or deleted short quote using prefix and suffix', () => {
    const edited: MarkdownAnchorBlock[] = [
      { startLine: 1, endLine: 1, text: '其他段落。' },
      {
        startLine: 15,
        endLine: 15,
        text: '紧急止损须先摘除 Worker 工具再关 feature_flag_v2，避免线上异常。'
      }
    ]
    const result = resolveMarkdownReviewAnchor(edited, {
      endLine: 10,
      quote: 'model3d_enabled',
      anchorContext: {
        prefix: '先摘除 Worker 工具再关 ',
        suffix: '，避免线上异常。'
      }
    })
    expect(result.kind).toBe('fuzzy')
    if (result.kind === 'fuzzy') {
      expect(result.blockIndex).toBe(1)
      expect(edited[1]!.text.slice(result.start, result.end)).toBe('feature_flag_v2')
    }
  })

  it('falls back to matching section heading when text and surrounding words are gone', () => {
    const rewritten: MarkdownAnchorBlock[] = [
      { startLine: 1, endLine: 1, text: '开头新增很多内容' },
      {
        startLine: 20,
        endLine: 20,
        text: '2. 上线前必须清零的依赖',
        headingText: '2. 上线前必须清零的依赖'
      },
      { startLine: 22, endLine: 22, text: '全新的依赖检查清单条目。' }
    ]
    const result = resolveMarkdownReviewAnchor(rewritten, {
      endLine: 10,
      quote: '完全被删掉的一句话',
      anchorContext: {
        heading: '2. 上线前必须清零的依赖'
      }
    })
    expect(result).toEqual({
      kind: 'nearby',
      blockIndex: 2,
      reason: 'heading'
    })
  })

  it('falls back to original line block or closest preceding block when no heading matches', () => {
    const atLine = resolveMarkdownReviewAnchor(DOC_BLOCKS, {
      endLine: 5,
      quote: '完全不存在的引文'
    })
    expect(atLine).toEqual({ kind: 'nearby', blockIndex: 2, reason: 'line-block' })

    const atGap = resolveMarkdownReviewAnchor(DOC_BLOCKS, {
      endLine: 6,
      quote: '完全不存在的引文'
    })
    expect(atGap).toEqual({ kind: 'nearby', blockIndex: 2, reason: 'nearest-block' })

    const pastEnd = resolveMarkdownReviewAnchor(DOC_BLOCKS, {
      endLine: 500,
      quote: '完全不存在的引文'
    })
    expect(pastEnd).toEqual({ kind: 'nearby', blockIndex: 4, reason: 'nearest-block' })
  })

  it('keeps unquoted comments anchored on non-text content blocks like images or diagrams', () => {
    const imageOnly: MarkdownAnchorBlock[] = [
      { startLine: 1, endLine: 1, text: '', hasContent: true }
    ]
    expect(resolveMarkdownReviewAnchor(imageOnly, { endLine: 1 })).toEqual({
      kind: 'block',
      blockIndex: 0
    })
  })

  it('never misses home-block exact matches when more than 200 earlier occurrences exist', () => {
    const blocks: MarkdownAnchorBlock[] = Array.from({ length: 240 }, (_, index) => ({
      startLine: index * 2 + 1,
      endLine: index * 2 + 1,
      text: `row ${index}: flag = true`
    }))
    const result = resolveMarkdownReviewAnchor(blocks, {
      startLine: 461,
      endLine: 461,
      quote: 'true',
      anchorContext: { prefix: 'row 230: flag = ' }
    })
    expect(result).toEqual({
      kind: 'exact',
      blockIndex: 230,
      segments: [{ blockIndex: 230, start: 16, end: 20 }]
    })
  })

  it('prefers text-fuzzy match over unrelated distant single-side context and handles section gaps', () => {
    const blocks: MarkdownAnchorBlock[] = [
      { startLine: 1, endLine: 1, text: 'Unrelated note for details. Nothing else here.' },
      { startLine: 20, endLine: 20, text: 'Section A', headingText: 'Section A' },
      { startLine: 22, endLine: 22, text: 'First item in section.' },
      { startLine: 74, endLine: 74, text: 'Near bottom of section.' },
      {
        startLine: 100,
        endLine: 100,
        text: 'Release pipeline enforces strict sync -> core -> bff -> web verification.'
      }
    ]
    const fuzzy = resolveMarkdownReviewAnchor(blocks, {
      endLine: 100,
      quote: 'Release pipeline enforces strict sync -> core -> web verification.',
      anchorContext: { prefix: 'Old prefix for details.', suffix: 'Old suffix.' }
    })
    expect(fuzzy.kind).toBe('fuzzy')
    if (fuzzy.kind === 'fuzzy') {
      expect(fuzzy.blockIndex).toBe(4)
    }

    const sectionGap = resolveMarkdownReviewAnchor(blocks, {
      endLine: 75,
      quote: 'Deleted line inside section',
      anchorContext: { heading: 'Section A' }
    })
    expect(sectionGap).toEqual({ kind: 'nearby', blockIndex: 3, reason: 'heading' })
  })

  it('preserves offsets across length-expanding Unicode lowercase characters and truncated headings', () => {
    const longHeading = 'H'.repeat(180)
    const blocks: MarkdownAnchorBlock[] = [
      { startLine: 1, endLine: 1, text: longHeading, headingText: longHeading },
      {
        startLine: 3,
        endLine: 3,
        text: 'İstanbul prefix stays intact and target_v2 follows immediately.'
      }
    ]
    const result = resolveMarkdownReviewAnchor(blocks, {
      endLine: 3,
      quote: 'target_v1',
      anchorContext: {
        prefix: 'prefix stays intact and ',
        suffix: ' follows immediately.',
        heading: longHeading.slice(0, 160)
      }
    })
    expect(result.kind).toBe('fuzzy')
    if (result.kind === 'fuzzy') {
      expect(blocks[1]!.text.slice(result.start, result.end)).toBe('target_v2')
    }
  })

  it('keeps a legacy comment by its original lines instead of jumping to a distant lookalike', () => {
    const blocks: MarkdownAnchorBlock[] = [
      {
        startLine: 180,
        endLine: 180,
        text: '3.3 每个入口打开到哪里',
        headingText: '3.3 每个入口打开到哪里'
      },
      { startLine: 185, endLine: 190, text: '首页工具卡 进生成页 左侧选中该工具' },
      {
        startLine: 360,
        endLine: 360,
        text: '5. 生成页右侧 History（新增）',
        headingText: '5. 生成页右侧 History（新增）'
      }
    ]
    expect(
      resolveMarkdownReviewAnchor(blocks, {
        startLine: 181,
        endLine: 191,
        quote: '生成页，右侧 History'
      })
    ).toEqual({ kind: 'nearby', blockIndex: 1, reason: 'nearest-block' })
  })

  it('returns empty only when the document has no visible content', () => {
    expect(resolveMarkdownReviewAnchor([], { endLine: 5, quote: 'anything' })).toEqual({
      kind: 'empty'
    })
    expect(
      resolveMarkdownReviewAnchor([{ startLine: 1, endLine: 1, text: '' }], {
        endLine: 5,
        quote: 'anything'
      })
    ).toEqual({ kind: 'empty' })
  })
})
