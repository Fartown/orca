import { describe, expect, it } from 'vitest'
import { fingerprintPayload } from './html-fingerprint'
import type { HtmlQuoteAnchor } from './html-quote'
import { createHtmlSourceLocator, createHtmlSourceVerifier } from './html-source-lines'

function paragraph(text: string, path: number[], offset = 0): HtmlQuoteAnchor {
  return {
    quote: text.slice(0, 2000),
    anchorContext: {
      html: {
        version: 2,
        repeated: false,
        length: text.length,
        digest: fingerprintPayload(text),
        start: { tag: 'p', path, offset },
        end: { tag: 'p', path, offset: offset + text.length }
      }
    }
  }
}

describe('createHtmlSourceLocator', () => {
  it('keeps physical lines through decoded entities, nested inline text and block separators', () => {
    const locate = createHtmlSourceLocator(
      [
        '<pre>',
        '  first&#10;line&NewLine;&amp; more',
        '    next</pre><p>文<strong>字</strong><br>尾</p>',
        '<table><tr><td>A</td><td>B&nbsp;C</td></tr></table>'
      ].join('\r\n')
    )

    expect(locate({ quote: 'line & more' })).toEqual({ startLine: 2, endLine: 2 })
    expect(locate({ quote: 'first line & more next 文字 尾' })).toEqual({
      startLine: 2,
      endLine: 3
    })
    expect(locate({ quote: '文字 尾\nA B C' })).toEqual({ startLine: 3, endLine: 4 })
    expect(locate({ quote: 'next' })).toEqual({ startLine: 3, endLine: 3 })
  })

  it('ignores non-rendered subtrees without splitting adjacent inline text', () => {
    const locate = createHtmlSourceLocator(`<head><title>secret</title></head>
      <body><p>foo<script>secret</script><style>secret</style><span hidden>secret</span><template>secret</template><span style="display: none !important">secret</span>bar</p>
      <p style="color: red; visibility: hidden">secret</p>
      <textarea>secret</textarea><select><option>secret</option></select></body>`)

    expect(locate({ quote: 'foobar' })).toEqual({ startLine: 2, endLine: 2 })
    expect(locate({ quote: 'secret' })).toBeNull()
    expect(locate({ quote: '   ' })).toBeNull()
  })

  it('does not invent a source line when malformed table content was merged', () => {
    const locate = createHtmlSourceLocator('before<table>\n<tr>\n<td>x</td>\n</tr>\nafter</table>')
    expect(locate({ quote: 'before' })).toBeNull()
  })

  it('rejects ambiguous legacy quotes instead of selecting the nearest offset', () => {
    const locate = createHtmlSourceLocator(
      '<p>one same old</p>\n<p>two same new</p>\n<p>two same new</p>'
    )
    expect(
      locate({ quote: 'same', anchorContext: { offset: 30, prefix: 'two', suffix: 'new' } })
    ).toBeNull()
  })

  it('rejects a surviving copy at the saved path when full neighboring blocks disagree', () => {
    const left = '甲'.repeat(64)
    const right = '乙'.repeat(64)
    const section = (name: string) => `<p>${name}${left}</p>\n<p>下载</p>\n<p>${right}${name}</p>`
    const saved = paragraph('下载', [2, 0])
    saved.anchorContext!.prefix = left.slice(1)
    saved.anchorContext!.suffix = right.slice(1)
    Object.assign(saved.anchorContext!.html!, {
      repeated: true,
      before: fingerprintPayload(`年报${left}`),
      block: fingerprintPayload('下载'),
      after: fingerprintPayload(`${right}年报`)
    })
    expect(createHtmlSourceVerifier(section('年报') + section('月报'))(saved)).toEqual({
      startLine: 2,
      endLine: 2
    })
    expect(createHtmlSourceVerifier(section('月报'))(saved)).toEqual({ reason: 'ambiguous' })
  })

  it('preserves paragraph boundaries when the joined selection is identical', () => {
    const saved = paragraph('甲 乙 丙', [0, 0])
    Object.assign(saved.anchorContext!.html!, {
      end: { tag: 'p', path: [2, 0], offset: 3 },
      span: fingerprintPayload([fingerprintPayload('甲'), fingerprintPayload('乙 丙')]),
      blockIdentity: 'unique',
      blockOffset: 0,
      blockEndOffset: 3
    })
    expect(createHtmlSourceLocator('<p>甲 乙</p>\n<p>丙</p>')(saved)).toBeNull()
    expect(createHtmlSourceLocator('<p>前言</p>\n<p>甲</p>\n<p>乙 <em>丙</em></p>')(saved)).toEqual(
      {
        startLine: 2,
        endLine: 3
      }
    )
  })

  it('does not reuse a keyed paragraph to verify a deleted second occurrence', () => {
    const key = fingerprintPayload([['p', 'id', 'a']])
    const saved: HtmlQuoteAnchor = {
      quote: '通过',
      anchorContext: {
        prefix: '甲通过 乙',
        html: {
          version: 2,
          repeated: true,
          length: 2,
          digest: fingerprintPayload('通过'),
          block: fingerprintPayload('甲通过 乙通过'),
          start: { path: [0, 0], tag: 'p', offset: 5, key, ownKey: true },
          end: { path: [0, 0], tag: 'p', offset: 7, key, ownKey: true }
        }
      }
    }
    expect(createHtmlSourceVerifier('<p id="a">甲通过\n乙通过</p>')(saved)).toEqual({
      startLine: 2,
      endLine: 2
    })
    expect(createHtmlSourceVerifier('<p id="a">甲通过</p>')(saved)).toEqual({ reason: 'ambiguous' })
  })

  it('counts CSS-hidden siblings, comments and whitespace in structural endpoints', () => {
    const verify = createHtmlSourceVerifier(
      '<style>.off {display:none}</style><p class="off">same</p>\n<!--same--><p>same</p>'
    )
    expect(verify(paragraph('same', [3, 0]))).toEqual({ startLine: 2, endLine: 2 })
    expect(verify(paragraph('same', [4, 0]))).toEqual({ reason: 'ambiguous' })
  })

  it('maps the full cross-line selection and rejects an edit beyond the excerpt', () => {
    const start = `A${'b'.repeat(1999)}`
    const anchor = paragraph(`${start} last row`, [0, 0])
    const locate = (tail: string) => createHtmlSourceLocator(`<p>${start}\n${tail}</p>`)(anchor)
    expect(locate('last row')).toEqual({ startLine: 1, endLine: 2 })
    expect(locate('last cow')).toBeNull()
  })

  it('does not verify a script-created paragraph against an unrelated static copy', () => {
    const saved = paragraph('下载', [1, 0])
    Object.assign(saved.anchorContext!.html!, {
      block: fingerprintPayload('下载'),
      before: fingerprintPayload('年报'),
      blockIdentity: 'unique',
      blockOffset: 0,
      blockEndOffset: 2
    })
    const script = `<script>document.body.innerHTML='<p>年报</p><p>下载</p>'</script>`
    expect(createHtmlSourceLocator(`<body>\n<p>下载</p>\n${script}`)(saved)).toBeNull()
    expect(
      createHtmlSourceLocator(`<p>年报</p><nav><strong>下载</strong></nav>${script}`)(saved)
    ).toBeNull()
    const moved = '<p>前言</p>\n<p>年报</p>\n<p><em>下载</em></p><script></script>'
    expect(createHtmlSourceLocator(moved)(saved)).toEqual({ startLine: 3, endLine: 3 })
  })

  it('does not attribute a changed field or a runtime-only value to source', () => {
    const saved = paragraph('100', [0, 0], 3)
    saved.anchorContext!.prefix = '收入：'
    const locate = createHtmlSourceLocator(
      '<p>支出：100</p><script>document.body.innerText="water"</script>'
    )
    expect(locate(saved)).toBeNull()
    expect(locate(paragraph('water', [0, 0]))).toBeNull()
  })
})
