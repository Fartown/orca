import { expect, it } from 'vitest'
import { skillReviewBlocks } from './skill-review-blocks'

it('anchors metadata, Markdown and literal code to their original source lines', () => {
  expect(
    skillReviewBlocks('SKILL.md', '\uFEFF---\r\nname: x\r\n...\r\n\r\n# Title\r\n\r\nBody')
  ).toEqual([
    { kind: 'metadata', line: 1, text: '\uFEFF---\nname: x\n...' },
    { kind: 'markdown', line: 5, text: '# Title\n\n' },
    { kind: 'markdown', line: 7, text: 'Body' }
  ])
  expect(skillReviewBlocks('script.txt', '# Title\n\n<x>')).toEqual([
    { kind: 'code', line: 1, text: '# Title' },
    { kind: 'code', line: 2, text: '' },
    { kind: 'code', line: 3, text: '<x>' }
  ])
})
