import { expect, it } from 'vitest'
import { layoutBoardSticky } from './board-sticky-layout'
import { readBoardParagraphs } from './board-text-runs'
import { readFeishuBoardFile, writeFeishuBoardFile } from './feishu-board-file'
import { boardNodesToWrite } from './feishu-board-nodes'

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
  expect(setNote('他说：“先退款”，再约‘上门取件’', 150, 110).slice(1)).toEqual([
    '他说：“先退',
    '款”，再约‘上',
    '门取件’'
  ])
  expect(setNote('会员专享 “先行赔付” 计划', 120, 120).slice(1)).toEqual([
    '会员专享',
    '“先行赔',
    '付” 计划'
  ])
  // Spaces go where a line ends, and nothing else does.
  const spaced = setNote('费用 12.5% ，“运费险” 。待定', 100, 100).slice(1)
  expect(spaced.join('').replaceAll(' ', '')).toBe('费用12.5%，“运费险”。待定')
})

it('gives marks the room they take in the font Feishu uses', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 40">${text('说“好”·ab', 10, 20)}</svg>`
  const file = writeFeishuBoardFile(svg, { nodes: [NODES[1]] }, new Map())
  const placed = Array.from(file.matchAll(/<tspan([^>]*)>([^<]+)<\/tspan>/g), ([, tag, mark]) => [
    mark,
    / x="([^"]*)"/.exec(tag)?.[1],
    /text-anchor="(\w+)"/.exec(tag)?.[1]
  ])
  expect(placed).toEqual([
    ['说', '10', 'start'],
    ['“', '38', 'end'],
    ['好', '38', 'start'],
    ['”', '52', 'start'],
    ['·', '73', 'middle'],
    ['ab', '80', 'start']
  ])
  expect(file).toContain('textLength="16.534"')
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
  expect(file).toContain(' d="M 3 0 C 18 0 38 0 110 0 L 209 0"')
})

it('makes nodes Feishu takes, and draws what its nodes leave out', () => {
  const line = (id: string, width: number, d: string) =>
    `<g id="${id}" transform="translate(40, 30)"><path fill="none" stroke="#e3b587" stroke-width="${width}" d="${d}"/></g>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200">${line('c1:1', 16, 'M 0 0 L 100 0')}${line('c1:2', 2, 'M 0 0 C 50 0 50 60 100 60')}${line('c1:3', 2, 'M 0 0 L 100 0')}</svg>`
  const connector = (id: string, shape: string, height: number) => ({
    id,
    type: 'connector',
    x: 40,
    y: 30,
    width: 100,
    height,
    z_index: 1,
    text: {},
    style: { border_width: 'narrow', border_style: 'solid' },
    connector: { shape, start: { arrow_style: 'none' }, end: { arrow_style: 'none' } }
  })
  const nodes = [
    connector('c1:1', 'straight', 0),
    connector('c1:2', 'curve', 60),
    connector('c1:3', 'straight', 0),
    NODES[1],
    NODES[2],
    { ...NODES[2], id: 'd1:2', image: { token: '<svg><path d="M0 0"/></svg>' } }
  ]
  const image = { mimeType: 'image/png', base64: 'aGk=' }
  const file = writeFeishuBoardFile(svg, { nodes }, new Map([['d1:1', image]]))
  const board = readFeishuBoardFile(file)
  if (!board) {
    throw new Error('not a whiteboard')
  }
  const tokens = new Map([['d1:1', 'on-the-new-board']])
  const written = boardNodesToWrite({ ...board, svg: file }, 'ou_me', tokens).nodes

  expect(written).toMatchObject([
    // Drawn from 8 units left of it, because a plain end stops half its width early.
    { id: 'c1:1', type: 'svg', x: 32, y: 22, width: 116, height: 16, z_index: 1 },
    { id: 'c1:2', type: 'svg', x: 39, y: 29, width: 102, height: 62 },
    { id: 'c1:3', type: 'connector', connector: { shape: 'straight' } },
    { id: 'w1:1', type: 'sticky_note', sticky_note: { user_id: 'ou_me' } },
    { id: 'd1:1', type: 'image', image: { token: 'on-the-new-board' } },
    { id: 'd1:2', type: 'svg', svg: { svg_code: '<svg><path d="M0 0"/></svg>' } }
  ])
  expect(written[2]).not.toHaveProperty('text')
  expect(JSON.stringify(written[0])).toContain('viewBox=\\"-8 -8 116 16\\"')
  expect(JSON.stringify(written[0])).toContain('stroke-width=\\"16\\"')
})
