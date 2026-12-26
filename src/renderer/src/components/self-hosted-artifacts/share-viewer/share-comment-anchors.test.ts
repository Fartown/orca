// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import {
  captureShareCommentBlock,
  captureShareCommentSelection,
  placeShareComment,
  ShareCommentPage
} from './share-comment-anchors'

// The page's rendered blocks, as ShareCommentBlock and the markdown components emit them.
function block(start: number, end: number, inner: string): string {
  return `<div data-share-comment-block="" data-source-line="${start}" data-source-end-line="${end}">${inner}<button data-share-comment-chrome="">+</button></div>`
}

const PAGE = [
  block(1, 1, '<h2>上线说明</h2>'),
  block(3, 3, '<p>评论定位要准：第一个评论在这里，第二个评论在那里。</p>'),
  block(5, 7, '<p>第一行<br>\n第二行<br>\n第三行，选中这里</p>'),
  block(
    9,
    9,
    '<p>带 <strong>粗体</strong> 和 <span class="katex"><span class="katex-mathml">x^2</span><span class="katex-html">x2</span></span> 公式</p>'
  ),
  block(11, 11, '<p>跨段落的第一段，结尾在这里。</p>'),
  block(13, 13, '<p>跨段落的第二段，开头在这里。</p>'),
  block(
    15,
    18,
    '<table><tbody><tr data-source-line="15"><td>列一</td><td>列二</td></tr><tr data-source-line="17"><td>甲一</td><td>甲二</td></tr><tr data-source-line="18"><td>乙一</td><td>乙二</td></tr></tbody></table>'
  ),
  block(20, 24, '<pre><code>const one = 1\nconst two = 2\nconst three = 3\n</code></pre>'),
  `<ul><li>${block(26, 26, `父项自己的文字<ul><li>${block(27, 27, '子项一')}</li></ul>`)}</li></ul>`
].join('')

function mount(html = PAGE): { body: HTMLElement; page: () => ShareCommentPage } {
  const body = document.createElement('div')
  body.className = 'orca-share-body'
  body.innerHTML = html
  document.body.replaceChildren(body)
  return { body, page: () => new ShareCommentPage(body) }
}

/** A DOM selection over the `occurrence`-th time `text` appears in a single text node. */
function select(body: HTMLElement, text: string, occurrence = 0, endText?: string): Range {
  const nodes: Text[] = []
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (
      node instanceof Text &&
      !node.parentElement?.closest('[data-share-comment-chrome], .katex-mathml')
    ) {
      nodes.push(node)
    }
  }
  const find = (needle: string, skip: number): { node: Text; at: number } => {
    let seen = 0
    for (const node of nodes) {
      for (let at = node.data.indexOf(needle); at !== -1; at = node.data.indexOf(needle, at + 1)) {
        if (seen++ === skip) {
          return { node, at }
        }
      }
    }
    throw new Error(`${needle} not on the page`)
  }
  const start = find(text, occurrence)
  const end = endText ? find(endText, 0) : { node: start.node, at: start.at }
  const range = document.createRange()
  range.setStart(start.node, start.at)
  range.setEnd(end.node, end.at + (endText ?? text).length)
  return range
}

function placedText(placement: ReturnType<typeof placeShareComment>): string[] {
  return placement.kind === 'text' ? placement.ranges.map((range) => range.toString()) : []
}

afterEach(() => document.body.replaceChildren())

/** The text before a placed range inside its node, to tell repeated words apart. */
function textBefore(placement: ReturnType<typeof placeShareComment>): string | null {
  const range = placement.kind === 'text' ? placement.ranges[0] : null
  return range ? (range.startContainer.textContent ?? '').slice(0, range.startOffset) : null
}

describe('share comment multi-tier anchor placement', () => {
  it('records block line ranges, visible quote text, and surrounding heading/prefix/suffix context', () => {
    const { body, page } = mount()
    const captured = captureShareCommentSelection(page(), select(body, '选中这里'))
    expect(captured?.range).toEqual({ startLine: 5, endLine: 7 })
    expect(captured?.quote).toBe('选中这里')
    expect(captured?.anchorContext?.heading).toBe('上线说明')
    expect(captured?.anchorContext?.prefix).toContain('第三行，')
    expect(captured?.anchorContext?.suffix).toContain('带 粗体')

    expect(captureShareCommentSelection(page(), select(body, '乙二'))?.range).toEqual({
      startLine: 15,
      endLine: 18
    })
    // A formula contributes the text it shows, not its hidden TeX.
    expect(captureShareCommentSelection(page(), select(body, '粗体', 0, '公式'))?.quote).toBe(
      '粗体 和 x2 公式'
    )
    const across = captureShareCommentSelection(page(), select(body, '结尾在这里', 0, '开头在这里'))
    expect(across?.range).toEqual({ startLine: 11, endLine: 13 })
    expect(across?.quote).toBe('结尾在这里。\n跨段落的第二段，开头在这里')
    expect(placedText(placeShareComment(page(), across!))).toEqual([
      '结尾在这里。',
      '跨段落的第二段，开头在这里'
    ])
  })

  it('disambiguates repeated text within the same paragraph using captured context', () => {
    const { body, page } = mount()
    const repeated = captureShareCommentSelection(page(), select(body, '评论', 2))!
    expect(textBefore(placeShareComment(page(), repeated))).toBe(
      '评论定位要准：第一个评论在这里，第二个'
    )
    expect(
      placeShareComment(page(), { range: repeated.range, quote: repeated.quote })
    ).toMatchObject({
      kind: 'unresolved',
      block: null,
      reason: 'ambiguous'
    })
  })

  it('lets a parent list item own its text and comments on whole blocks by their text', () => {
    const { body, page } = mount()
    const parent = captureShareCommentSelection(page(), select(body, '父项自己的文字'))
    expect(parent?.range).toEqual({ startLine: 26, endLine: 26 })
    expect(parent?.quote).toBe('父项自己的文字')

    const whole = captureShareCommentBlock(
      body.querySelector<HTMLElement>('[data-source-line="11"]')!
    )
    expect(whole.range).toEqual({ startLine: 11, endLine: 11 })
    expect(whole.quote).toBe('跨段落的第一段，结尾在这里。')
    expect(whole.wholeBlock).toBe(true)
    expect(whole.anchorContext?.heading).toBe('上线说明')
    expect(placedText(placeShareComment(page(), whole))).toEqual(['跨段落的第一段，结尾在这里。'])
  })

  it('preserves exact movement and distinguishes rewrites, confirmed gaps and missing references', () => {
    const { body, page } = mount()
    const note = captureShareCommentSelection(page(), select(body, '乙二'))!

    // Paragraph inserted above shifts line numbers: exact match recovers moved quote.
    const shifted = mount(
      block(1, 1, '<p>新增的一段。</p>') +
        PAGE.replaceAll(
          /data-source-line="(\d+)"/g,
          (_, line) => `data-source-line="${Number(line) + 4}"`
        )
    )
    expect(placedText(placeShareComment(shifted.page(), note))).toEqual(['乙二'])

    // In-place rewrite of short quote: prefix/suffix pinch parks unresolved card right on the edited cell.
    const rewrittenCell = mount(PAGE.replace('乙二', '改过了'))
    const pinched = placeShareComment(rewrittenCell.page(), note)
    expect(pinched.kind).toBe('unresolved')
    if (pinched.kind === 'unresolved') {
      expect(pinched.block).toBe(rewrittenCell.body.querySelector('[data-source-line="15"]'))
      expect(pinched.anchorRanges?.[0]?.toString()).toBe('改过了')
    }

    const deleted = mount(PAGE.replace(block(11, 11, '<p>跨段落的第一段，结尾在这里。</p>'), ''))
    const paragraph = captureShareCommentBlock(
      body.querySelector<HTMLElement>('[data-source-line="11"]')!
    )
    expect(placeShareComment(deleted.page(), paragraph)).toMatchObject({
      kind: 'unresolved',
      reason: 'deleted',
      block: null
    })
    const unrelated = mount(block(11, 11, '<p>别的文章。</p>'))
    expect(placeShareComment(unrelated.page(), paragraph)).toMatchObject({
      kind: 'unresolved',
      reason: 'missing',
      block: null
    })
  })

  it('finds a drawing again by what it shows, not by its lines or by words that name it', () => {
    const drawing = (line: number, path: string) =>
      block(line, line, '<div>加载中…</div>').replace(
        '<div ',
        `<div data-share-comment-quote="${path}" `
      )
    const { body, page } = mount(
      `${block(1, 1, '<p>见 ./a.svg</p>')}<table><tbody><tr><td>${drawing(3, './b.svg')}</td><td>${drawing(3, './a.svg')}</td></tr></tbody></table>${drawing(5, './b.svg')}`
    )
    const [, inFirstCell, inSecondCell, below] = body.querySelectorAll<HTMLElement>(
      '[data-share-comment-block]'
    )
    const saved = [inFirstCell!, inSecondCell!, below!].map((element) => {
      const { range, quote, anchorContext } = captureShareCommentBlock(element)
      return { range, quote, anchorContext }
    })
    expect(saved.map(({ quote }) => quote)).toEqual(['./b.svg', './a.svg', './b.svg'])
    expect(saved.map((note) => placeShareComment(page(), note))).toEqual([
      { kind: 'block', block: inFirstCell },
      { kind: 'block', block: inSecondCell },
      { kind: 'block', block: below }
    ])

    const moved = mount(drawing(8, './b.svg') + drawing(9, './b.svg') + drawing(12, './a.svg'))
    expect(placeShareComment(moved.page(), saved[1]!)).toEqual({
      kind: 'block',
      block: moved.body.lastElementChild
    })
    expect(placeShareComment(moved.page(), saved[0]!)).toMatchObject({ reason: 'ambiguous' })
  })

  it('requires image evidence to place a saved unquoted comment after the block changes', () => {
    const { body, page } = mount(block(1, 1, '<p><img src="./arch.png" alt="arch"></p>'))
    const imageBlock = body.querySelector<HTMLElement>('[data-source-line="1"]')!
    const draft = captureShareCommentBlock(imageBlock)
    // Orca finds a picture again by its name.
    expect(draft.quote).toBe('arch')
    expect(placeShareComment(page(), draft)).toEqual({
      kind: 'block',
      block: imageBlock
    })
    imageBlock.querySelector('img')!.src = './replacement.png'
    for (const anchorContext of [draft.anchorContext, undefined]) {
      expect(placeShareComment(page(), { range: draft.range, anchorContext })).toEqual({
        kind: 'unresolved',
        block: null,
        reason: 'missing'
      })
    }
  })
})
