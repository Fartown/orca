import { expect, it } from 'vitest'
import { layoutBoardSticky } from './board-sticky-layout'
import { readBoardParagraphs } from './board-text-runs'
import { readFeishuBoardFile, writeFeishuBoardFile } from './feishu-board-file'

function setNote(text: string, width: number, height: number, hasAuthor = false) {
  const { fontSize, lines } = layoutBoardSticky({
    width,
    height,
    hasAuthor,
    paragraphs: readBoardParagraphs({ text }),
    verticalAlign: 'mid'
  })
  return [
    Math.round(fontSize * 10) / 10,
    ...lines.map(({ runs }) => runs.map((run) => run.text).join(''))
  ]
}

it('sets the text of a note in the size and lines Feishu shows it in', () => {
  const lines = (...counts: number[]) => counts.map((count) => '国'.repeat(count))
  expect(setNote('国'.repeat(9), 268, 84)).toEqual([28.9, ...lines(9)])
  expect(setNote('国'.repeat(11), 268, 84)).toEqual([26.1, ...lines(10, 1)])
  expect(setNote('国'.repeat(60), 268, 84)).toEqual([13.1, ...lines(19, 19, 19, 3)])
  expect(setNote('国'.repeat(20), 170, 170)).toEqual([25.5, ...lines(6, 6, 6, 2)])
  expect(setNote('国'.repeat(20), 170, 170, true)).toEqual([21.8, ...lines(7, 7, 6)])
  expect(setNote('质检分级：免检、抽检、全检', 268, 84, true).slice(1)).toEqual([
    '质检分级：免检、抽检、全',
    '检'
  ])
  expect(setNote('see docs/issue/readme.md for more', 170, 120).slice(1)).toEqual([
    'see docs/issue/',
    'readme.md for',
    'more'
  ])
})

const text = (content: string, x: number, y: number) =>
  `<text font-size="14" font-family="Noto Sans SC" font-weight="normal" fill="#1f2329" text-anchor="start" dominant-baseline="alphabetic" x="${x}"><tspan x="${x}" y="${y}"><tspan x="${x}" text-anchor="start">${content}</tspan></tspan></text>`

const EXPORTED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 200"><defs><marker id="connector-arrow-0" markerUnits="userSpaceOnUse" markerWidth="40" markerHeight="40" refX="7" refY="0" orient="auto" overflow="visible"><path d="M 0 0" stroke-width="2"/></marker></defs><g id="c1:1" transform="translate(120, 20)"><path fill="none" stroke="#8f959e" stroke-width="2" marker-end="url(#connector-arrow-0)" stroke-dasharray="0 0 213 7" d="M 0 0 C 15 0 38 1.8e-15 110 0 L 220 0"/><g transform="translate(107, -6.1e-17) translate(-140, -14.136)">${text('约好 &amp; 时间', 8, 20.471)}</g></g><g id="w1:1" transform="translate(0, 60)"><rect x="0" y="0" width="100" height="60" fill="#fef1ce" stroke="none" stroke-width="0"/>${text('先看&lt;库存&gt;', 3, 20)}</g><g id="d1:1" transform="translate(300, 60)"><image x="0" y="0" width="40" height="40" href="https://example.com/needs-login" preserveAspectRatio="xMidYMid slice"/></g></svg>`

const attached = (id: string) => ({ arrow_style: 'none', attached_object: { id } })
const NODES = [
  {
    id: 'c1:1',
    type: 'connector',
    width: 220,
    height: 1,
    style: { border_width: 'narrow', border_style: 'solid' },
    connector: {
      caption_position: 0.5,
      captions: { data: [{ text: '约好 & 时间', horizontal_align: 'left' }] },
      start: attached('o1:1'),
      end: { ...attached('o1:2'), arrow_style: 'line_arrow' }
    }
  },
  {
    id: 'w1:1',
    type: 'sticky_note',
    width: 100,
    height: 60,
    text: { text: '先看<库存>', vertical_align: 'mid' },
    sticky_note: { user_id: 'ou_someone', show_author_info: false }
  },
  { id: 'd1:1', type: 'image', width: 40, height: 40, image: { token: 'only-on-that-board' } }
]

it('keeps a whiteboard in its drawing, without who wrote it, and gives it back', () => {
  const image = { mimeType: 'image/png', base64: 'aGk=' }
  const file = writeFeishuBoardFile(EXPORTED, { nodes: NODES }, new Map([['d1:1', image]]))

  expect(file).not.toMatch(/ou_someone|only-on-that-board|needs-login/)
  const board = readFeishuBoardFile(file)
  expect(board?.images).toEqual(new Map([['d1:1', image]]))
  expect(board?.nodes).toEqual([
    NODES[0],
    { ...NODES[1], sticky_note: { show_author_info: false } },
    { ...NODES[2], image: {} }
  ])
  expect(readFeishuBoardFile(EXPORTED)).toBeNull()
})

it('puts the words of a connector on its middle and leaves the line open there', () => {
  const file = writeFeishuBoardFile(EXPORTED, { nodes: NODES }, new Map())
  const [, x, , left] =
    /translate\(([\d.]+), (-?[\d.]+)\) translate\((-[\d.]+), /.exec(file)?.map(Number) ?? []
  const [, holeX, , holeWidth] = / M ([\d.]+) (-[\d.]+) h ([\d.]+) v /.exec(file)?.map(Number) ?? []
  // From where the line leaves its shape to where the arrow starts.
  expect(x).toBeCloseTo((3 + 210) / 2, 0)
  expect(left).toBeCloseTo(-holeWidth / 2, 1)
  expect(holeX + holeWidth / 2).toBeCloseTo(x, 1)
  expect(Number(/ d="M ([\d.]+) 0 C /.exec(file)?.[1])).toBeCloseTo(3, 1)
  expect(file).toContain(' L 216 0"')
})
