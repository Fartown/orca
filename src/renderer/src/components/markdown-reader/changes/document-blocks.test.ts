import { describe, expect, it } from 'vitest'
import { documentChanges, sourceBlocks } from './document-blocks'

const BEFORE = `# Title

First paragraph.

- one
- two

\`\`\`sh
a

b
\`\`\`

Last.`

const changesTo = (now: string) =>
  documentChanges(
    sourceBlocks(BEFORE).map(({ text }) => text),
    sourceBlocks(now)
  )

describe('documentChanges', () => {
  it('has a fence with a blank line in it as one block, and each item of a list as its own', () => {
    expect(sourceBlocks(BEFORE).map(({ startLine, endLine }) => [startLine, endLine])).toEqual([
      [1, 1],
      [3, 3],
      [5, 5],
      [6, 6],
      [8, 12],
      [14, 14]
    ])
  })

  it('finds nothing when only blank lines are different', () => {
    expect(changesTo(BEFORE.replaceAll('\n\n', '\n\n\n').replace('a\n\n\nb', 'a\n\nb'))).toEqual([])
  })

  it('says what was there, on the lines that it is on now', () => {
    expect(
      changesTo(BEFORE.replace('First', 'New line.\n\nFirst').replace('two', 'three'))
    ).toEqual([
      { startLine: 3, endLine: 3, before: '', after: 'New line.' },
      { startLine: 8, endLine: 8, before: '- two', after: '- three' }
    ])
  })

  it('puts what was taken out before the text that follows it', () => {
    expect(changesTo(BEFORE.replace('First paragraph.\n\n', ''))).toEqual([
      { startLine: 3, endLine: 3, before: 'First paragraph.', after: '' }
    ])
  })
})
