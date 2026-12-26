import { expect, it } from 'vitest'
import { markdownTextDigest } from '../markdown-review-anchor-recovery/markdown-span'
import { noteLinesIn } from './note-lines'
import type { NotePlace } from './note-place'

const TEXT = `# Plan

Line one of the paragraph,
line two has the words,
line three.

| Name | Text |
| --- | --- |
| a | first cell |
| b | second cell |

<table>
  <tr><td>raw first</td></tr>
  <tr><td>raw second</td></tr>
</table>

![The map](map.png)

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

Same words.

Between.

Same words.
`

/** Saved, as a view does, with the lines of the whole block. */
const on = (
  quote: string,
  [startLine, endLine]: [number, number],
  [prefix, suffix]: [string, string],
  repeated = false
): NotePlace => ({
  startLine,
  endLine,
  quote,
  anchor: { prefix, suffix, length: quote.length, digest: markdownTextDigest(quote), repeated }
})
const NOTES = {
  words: on('the words', [3, 5], ['paragraph, line two has', ', line three.']),
  cell: on('second cell', [7, 10], ['first cell b', 'raw first']),
  raw: on('raw second', [12, 15], ['raw first', 'Same words.']),
  later: on('Same words.', [28, 28], ['Between.', ''], true),
  picture: { startLine: 17, endLine: 17, quote: 'The map' },
  drawing: { startLine: 19, endLine: 22, quote: 'flowchart LR\n  A --> B' }
}
const linesIn = (text: string): Record<string, string> => {
  const linesOf = noteLinesIn(text)
  return Object.fromEntries(
    Object.entries(NOTES).map(([name, note]) => {
      const { startLine, endLine, isFound } = linesOf(note)
      return [name, `${startLine}-${endLine}${isFound ? '' : ' lost'}`]
    })
  )
}

it('gives the lines of the words, not of the block they are in', () => {
  expect(linesIn(TEXT)).toEqual({
    words: '4-4',
    cell: '10-10',
    raw: '14-14',
    later: '28-28',
    picture: '17-17',
    drawing: '19-22'
  })
})

it('follows them when lines are added above', () => {
  expect(linesIn(TEXT.replace('# Plan\n', '# Plan\n\nNew.\n'))).toEqual({
    words: '6-6',
    cell: '12-12',
    raw: '16-16',
    later: '30-30',
    picture: '19-19',
    drawing: '21-24'
  })
})

it('never points at the same words elsewhere once those it was on are gone', () => {
  const text = TEXT.replace('Between.\n\nSame words.\n', 'Between.\n')
    .replace('the words', 'other text')
    .replace('raw second', '')
    .replace('A --> B', 'A --> C')
  expect(linesIn(text)).toMatchObject({
    words: '3-5 lost',
    cell: '10-10',
    raw: '12-15 lost',
    later: '28-28 lost',
    drawing: '19-22 lost'
  })
})

it('takes the block it is drawn on when its words are not in the source as they are shown', () => {
  const formula = on('a squared', [3, 5], ['', ''])
  expect(noteLinesIn(TEXT)(formula, { startLine: 7, endLine: 10 })).toEqual({
    startLine: 7,
    endLine: 10,
    isFound: true
  })
})

it('tells sections that say the same apart, whatever changes around them', () => {
  const section = (name: string, last: string): string =>
    `## ${name}\n\nRetry three times.\nWait a minute.\n\n| Case | Wait |\n| --- | --- |\n| Timeout | 30 s |\n| ${last} | 30 s |\n`
  const text = `# Retries\n\n${section('Orders', 'No stock')}\n${section('Refunds', 'No money')}\nThe end.\n`
  const cell: NotePlace = on(
    '30 s',
    [18, 21],
    ['Case Wait Timeout 30 s No money', 'The end.'],
    true
  )
  const note = { ...cell, anchor: { ...cell.anchor, heading: 'Refunds' } }
  const linesOf = (source: string): string => {
    const { startLine, endLine, isFound } = noteLinesIn(source)(note)
    return `${startLine}-${endLine}${isFound ? '' : ' lost'}`
  }
  expect(linesOf(text)).toBe('21-21')
  expect(
    linesOf(text.replace('\nThe end.', '\nOther words.').replace('# Retries', '# Retries\n\nNew.'))
  ).toBe('23-23')
  // The section is gone; the one that is left says the same.
  expect(linesOf(text.slice(0, text.indexOf('## Refunds')))).toBe('18-21 lost')
})
