import { describe, expect, it } from 'vitest'
import { fingerprintPayload } from './html-fingerprint'
import { createMarkdownSourceVerifier } from './markdown-source-lines'

function selection(text: string, block = text) {
  return {
    quote: text.slice(0, 2000),
    anchorContext: {
      markdown: {
        length: text.length,
        digest: fingerprintPayload(text),
        block: fingerprintPayload(block),
        repeated: false
      }
    }
  }
}

describe('Markdown static selection verification', () => {
  it('maps rendered inline syntax, line breaks and selected table cells back to physical lines', () => {
    const verify = createMarkdownSourceVerifier(
      [
        '---',
        'title: omitted',
        '---',
        '# Summary',
        '',
        'The **profit** is [72%](https://omitted).',
        'Check &amp; confirm.',
        '',
        '| Team | Progress |',
        '| --- | --- |',
        '| East | **71%** |',
        '| West | `72%` |'
      ].join('\r\n')
    )
    const paragraph = 'The profit is 72%. Check & confirm.'
    expect(verify(selection('profit is 72%. Check', paragraph))).toEqual({
      startLine: 6,
      endLine: 7
    })
    expect(verify(selection('confirm.', paragraph))).toEqual({ startLine: 7, endLine: 7 })
    expect(verify(selection('West 72%', 'Team Progress East 71% West 72%'))).toEqual({
      startLine: 12,
      endLine: 12
    })
    expect(verify(selection('omitted'))).toEqual({ reason: 'no-static-match' })
  })

  it('never switches to a surviving copy or a copy under a different heading', () => {
    const saved = selection('Same sentence.')
    const second = {
      ...saved,
      anchorContext: {
        heading: 'Second',
        prefix: 'Second',
        suffix: 'End.',
        markdown: { ...saved.anchorContext.markdown, repeated: true }
      }
    }
    const first = '## First\n\nSame sentence.\n\n## Second\n\n'
    expect(createMarkdownSourceVerifier(`${first}Same sentence.\n\nEnd.`)(second)).toEqual({
      startLine: 7,
      endLine: 7
    })
    expect(createMarkdownSourceVerifier(`${first}Changed sentence.\n\nEnd.`)(second)).toEqual({
      reason: 'ambiguous'
    })
    expect(createMarkdownSourceVerifier(`${first}End.`)(second)).toEqual({ reason: 'ambiguous' })
    expect(createMarkdownSourceVerifier('Same sentence.\n\nSame sentence.')(saved)).toEqual({
      reason: 'ambiguous'
    })
  })

  it('does not accept a matching value after a field change, or a hidden duplicate', () => {
    const saved = selection('72%', 'Profit: 72%')
    const verify = createMarkdownSourceVerifier(
      '<!-- Profit: 72% -->\n\n<span hidden>Profit: 72%</span>\n\nSpending: 72%'
    )
    expect(verify(saved)).not.toHaveProperty('startLine')
    expect(
      createMarkdownSourceVerifier('<details>\n\nProfit: 72%\n\n</details>')(saved)
    ).not.toHaveProperty('startLine')
  })

  it('rejects a lone surviving paragraph when both excerpts were internal to the deleted copy', () => {
    const padding = 'x'.repeat(64)
    const paragraph = `${padding}target${padding}`
    const { markdown } = selection('target', paragraph).anchorContext
    const verify = createMarkdownSourceVerifier(paragraph)
    expect(
      verify({
        quote: 'target',
        anchorContext: {
          prefix: padding,
          suffix: padding,
          markdown: { ...markdown, repeated: true, before: fingerprintPayload(paragraph) }
        }
      })
    ).toEqual({ reason: 'ambiguous' })
  })

  it('does not let short context override two conflicting neighbors after a repeated block is removed', () => {
    const prefix = '甲'.repeat(64)
    const suffix = '乙'.repeat(64)
    const saved = selection('下载')
    const target = {
      ...saved,
      anchorContext: {
        prefix,
        suffix,
        markdown: {
          ...saved.anchorContext.markdown,
          repeated: true,
          before: fingerprintPayload(`年报${prefix}`),
          after: fingerprintPayload(`${suffix}年报`)
        }
      }
    }
    const remaining = [`月报${prefix}`, '下载', `${suffix}月报`].join('\n\n')
    const both = [`年报${prefix}`, '下载', `${suffix}年报`, remaining].join('\n\n')
    expect(createMarkdownSourceVerifier(both)(target)).toEqual({ startLine: 3, endLine: 3 })
    expect(createMarkdownSourceVerifier(remaining)(target)).toEqual({ reason: 'ambiguous' })
    expect(
      createMarkdownSourceVerifier(both)({
        ...target,
        anchorContext: {
          ...target.anchorContext,
          markdown: { ...target.anchorContext.markdown, ambiguousAtCapture: true }
        }
      })
    ).toEqual({ reason: 'ambiguous' })
  })

  it('checks the entire selection across blocks even when the stored excerpt is shorter', () => {
    const initial = 'A'.repeat(2020)
    const mark = selection(`${initial} last block`)
    expect(createMarkdownSourceVerifier(`${initial}\n\nlast **block**`)(mark)).toEqual({
      startLine: 1,
      endLine: 3
    })
    expect(createMarkdownSourceVerifier(`${initial}\n\nlast word`)(mark)).toEqual({
      reason: 'changed'
    })
  })

  it('requires unambiguous historical context for old records and refuses truncated legacy excerpts', () => {
    const verify = createMarkdownSourceVerifier(`Lead.\n\nA phrase.\n\n${'X'.repeat(2000)}`)
    expect(verify({ quote: 'A phrase.' })).toEqual({ reason: 'legacy' })
    expect(verify({ quote: 'A phrase.', anchorContext: { prefix: 'Lead.' } })).toEqual({
      startLine: 3,
      endLine: 3
    })
    expect(verify({ quote: 'X'.repeat(2000), anchorContext: { prefix: 'A phrase.' } })).toEqual({
      reason: 'legacy'
    })
  })
})
