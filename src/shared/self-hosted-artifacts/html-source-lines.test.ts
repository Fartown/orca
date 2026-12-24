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
