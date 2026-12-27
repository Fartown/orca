import { expect, it } from 'vitest'
import { layoutBoardSticky } from './board-sticky-layout'
import { readBoardParagraphs } from './board-text-runs'
import { readFeishuBoardFile, writeFeishuBoardFile } from './feishu-board-file'
import { boardToWrite } from './feishu-board-nodes'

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
  expect(setNote('填原因自动判断：能免寄回的直接免寄', 268, 84, true)).toEqual([
    21.5,
    '填原因自动判断：能免寄回',
    '的直接免寄'
  ])
  expect(setNote('偏远地区交给合作快递直退', 268, 84, true)).toEqual([
    21.5,
    '偏远地区交给合作快递直退'
  ])
  expect(setNote('国——国国——国国——国国——国国——国', 268, 84)).toEqual([
    25.5,
    '国——国国——国国——',
    '国国——国国——国'
  ])
  expect(setNote('nn——nnnn——nnnn——nnnn——nn', 150, 110)).toEqual([
    21.6,
    'nn——nnnn',
    '——nnnn——',
    'nnnn——nn'
  ])
  // Spaces go where a line ends, and nothing else does.
  const spaced = setNote('费用 12.5% ，“运费险” 。待定', 100, 100).slice(1)
  expect(spaced.join('').replaceAll(' ', '')).toBe('费用12.5%，“运费险”。待定')
})

it('gives marks the room they take in the font Feishu uses', () => {
  const decorated = text('说“好”·ab 吧', 10, 20).replace(
    'text-anchor="start">说',
    'text-anchor="start" text-decoration="underline line-through">说'
  )
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 40">${decorated}</svg>`
  const file = writeFeishuBoardFile(svg, { nodes: [NODES[1]] }, new Map())
  const placed = Array.from(file.matchAll(/<tspan([^>]*)>([^<]+)<\/tspan>/g), ([, tag, mark]) => [
    mark,
    / x="([^"]*)"/.exec(tag)?.[1],
    /text-anchor="(\w+)"/.exec(tag)?.[1]
  ])
  expect(placed).toEqual([
    ['说', '10', undefined],
    ['“', '38', 'end'],
    ['好', '38', undefined],
    ['”', '52', 'start'],
    ['·', '73', 'middle'],
    ['ab', '80', undefined],
    [' ', '96.451', undefined],
    ['吧', '99.587', undefined]
  ])
  expect(file).toContain('textLength="16.451"')
  const line = 'fill="none" stroke="#1f2329" stroke-width'
  expect(file).toContain(
    `</text><path ${line}="0.7" d="M 10 22.66 L 113.587 22.66"/><path ${line}="1" d="M 10 14.4 L 113.587 14.4"/><circle cx="73" cy="14.68" r="1.491" fill="#1f2329"/>`
  )
})

it('numbers the lists of a note and sets quotations apart as on screen', () => {
  const paragraph = (words: string, paragraph_type = 0, indent = 0, more = {}) => ({
    paragraph_type,
    indent,
    elements: [{ text_element: { text: words } }],
    ...more
  })
  const read = (...paragraphs: ReturnType<typeof paragraph>[]) =>
    readBoardParagraphs({
      text: paragraphs.map(({ elements }) => elements[0].text_element.text).join('\n'),
      rich_text: { paragraphs }
    })
  const items = read(
    paragraph('甲', 2, 0, { list_begin_index: 7 }),
    paragraph('乙', 2),
    paragraph('丙', 2, 1),
    paragraph('丁', 2, 1),
    paragraph('戊', 2, 2),
    paragraph('己', 2),
    paragraph('点', 1),
    paragraph('庚', 2)
  )
  expect(items.map(({ list }) => list?.number)).toEqual(['8', '9', 'a', 'b', 'i', '10', null, '1'])

  const quote = { quote: true }
  const { fontSize, lines } = layoutBoardSticky({
    width: 300,
    height: 300,
    hasAuthor: false,
    verticalAlign: 'top',
    paragraphs: read(
      paragraph('普通'),
      paragraph('引一', 0, 0, quote),
      paragraph('引二连着', 0, 0, quote),
      paragraph('中间'),
      paragraph('引用编号', 2, 0, quote),
      paragraph('引用圆点', 1, 0, quote)
    )
  })
  expect(fontSize).toBeCloseTo(28.984, 3)
  const places = lines.map(({ indent, top }) => [indent, top].map((at) => Math.round(at * 10) / 10))
  expect(places).toEqual([
    [0, 15],
    [10, 61],
    [10, 102.9],
    [0, 148.9],
    [50.3, 194.9],
    [50.3, 236.8]
  ])
})

it('leaves room beside a quotation in a shape, and starts at the top when that is too much', () => {
  const draw = (height: number, vertical_align: string, lines: number[], from: number) => {
    const shape = { composite_shape: { type: 'round_rect' }, text: { vertical_align } }
    const node = { id: 'o1:1', type: 'composite_shape', width: 240, height, ...shape }
    const words = lines.map((y) => `<tspan x="6" y="${y}"><tspan x="6">字</tspan></tspan>`)
    const bar = `M 7 ${from} L 7 ${from + 23.168} L 7 ${from} Z`
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 200"><g id="o1:1" transform="translate(0, 0)"><g><ellipse cx="21" cy="${from + 11.584}" rx="2" ry="2"/><text font-size="16" x="6">${words.join('')}</text><path d="${bar}"/></g></g></svg>`
    const file = writeFeishuBoardFile(svg, { nodes: [node] }, new Map())
    const read = (pattern: RegExp) => Array.from(file.matchAll(pattern), ([, value]) => value)
    return [
      ...read(/<tspan x="6" y="([^"]*)"/g),
      ...read(/ cy="([^"]*)"/g),
      ...read(/ d="([^"]*)"/g)
    ]
  }
  // All of it was read off Feishu's screen.
  const inside = ['80.072', '107.24', '134.408', '100', 'M 7 88.416 L 7 111.584 L 7 88.416 Z']
  expect(draw(200, 'mid', [84.072, 107.24, 130.408], 88.416)).toEqual(inside)
  const cut = ['24.824', '51.992', '79.16', '44.752', 'M 7 33.168 L 7 56.336 L 7 33.168 Z']
  expect(draw(84, 'bottom', [27.32, 50.488, 73.656], 31.664)).toEqual(cut)
})

it('ends a board where its words and its turned nodes do, and where Feishu does otherwise', () => {
  const canvas = (exported: string[], turn: string, ...words: [x: number, y: number][]) => {
    const node = { id: 'a1:1', type: 'text_shape', width: 200, height: 70 }
    const lines = words.map(
      ([x, y]) => `<tspan x="${x}" y="${y}"><tspan x="${x}">国国</tspan></tspan>`
    )
    const [width, height, viewBox] = exported
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}"><g id="a1:1" transform="translate(0, 0)${turn}"><text font-size="16" x="0">${lines.join('')}</text></g></svg>`
    const [root] = writeFeishuBoardFile(svg, { nodes: [node] }, new Map()).split('>')
    return Array.from(root.matchAll(/ (?:viewBox|width|height)="([^"]*)"/g), ([, value]) => value)
  }
  const around = ['240', '110', '-20 -20 240 110']
  expect(canvas(around, '', [0, 18.824], [168, 65.16])).toEqual(around)
  expect(canvas(around, '', [0, 88.328])).toEqual(['240', '133', '-20 -20 240 132.672'])
  expect(canvas(around, '', [0, -27.016])).toEqual(['240', '156', '-20 -65.84 240 155.84'])
  expect(canvas(around, '', [190, 18.824])).toEqual(['262', '110', '-20 -20 262 110'])
  // Feishu's export has this turn around the middle, and its screen around the corner.
  const turned = canvas(['110', '240', '45 -85 110 240'], ' rotate(90)', [0, 18.824])
  expect(turned).toEqual(['245', '305', '-90 -85 245 305'])
})

it('draws the line of a shape inside it, as round and as open as on screen', () => {
  const draw = (type: string, content: string, border_radius?: object) => {
    const node = { id: 'o1:1', type: 'composite_shape', width: 100, height: 40 }
    const nodes = [{ ...node, composite_shape: { type }, style: { border_radius } }]
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><g id="o1:1" transform="translate(0, 0)">${content}</g></svg>`
    return writeFeishuBoardFile(svg, { nodes }, new Map())
  }
  const paint = 'fill="#eff0f1" stroke="#bbbfc4" stroke-width="2"'
  const rect = `<rect x="0" y="0" width="100" height="40" ${paint} rx="6" ry="6"/>`
  expect(draw('round_rect', rect)).toContain(
    `<rect x="1" y="1" width="98" height="38" ${paint} rx="6" ry="6"/>`
  )
  const list =
    '<g><ellipse cx="9" cy="20" rx="3" ry="3" fill="none" stroke="#1f2329" stroke-width="1"/><text font-size="14"></text></g>'
  expect(draw('round_rect', rect + list)).toContain(list)
  const corners = { top_left: 0, top_right: 0, bottom_right: 4, bottom_left: 4 }
  expect(draw('round_rect', rect, corners)).toContain(
    'd="M 0 0 L 100 0 L 100 35 A 5 5 0 0 1 95 40 L 5 40 A 5 5 0 0 1 0 35 Z"'
  )
  // Drawn once more by the export, and closed on the right, where Feishu leaves it open.
  const side = 'M 100 40 L 6 40 A 6 6 0 0 1 0 34 L 0 6 A 6 6 0 0 1 6 0 L 100 0'
  const store = draw(
    'data_store2',
    `<path ${paint} d="${side} Z"/><path fill="none" stroke="#bbbfc4" stroke-width="2" d="${side}"/>`
  )
  const outline = 'd="M 100 40 L 7 40 A 7 7 0 0 1 0 33 L 0 7 A 7 7 0 0 1 7 0 L 100 0"'
  expect(store).toContain(`<clipPath id="feishu-cut-1-1"><path ${outline}/></clipPath>`)
  expect(store.match(/<path\b[^>]*\sstroke="[^>]*>/g)).toEqual([
    `<path clip-path="url(#feishu-cut-1-1)" fill="#eff0f1" stroke="#bbbfc4" stroke-width="4" ${outline}/>`
  ])
  const triangle =
    'M 50 40 L 1.8265182257086163 40 Q 0 40 1.05793240203502 39.153657061495046 L 49.23158770334175 0.6148686589414397 Q 50.00017623606944 0 50.76876116835231 0.6148701130721372 L 98.9420768734296 39.15365851562574 Q 100 40 98.17348923209262 40 Z'
  expect(draw('triangle', `<path ${paint} d="${triangle}"/>`)).toContain(
    'd="M 50.315 40.008 L 2.358 40.008 A 2.165 2.028 0 0 1 1.006 36.396 L 48.963 0.452 A 2.165 2.028 0 0 1 51.668 0.452 L 99.624 36.396 A 2.165 2.028 0 0 1 98.272 40.008 Z"'
  )
})

const text = (content: string, x: number, y: number) =>
  `<text font-size="14" font-family="Noto Sans SC" font-weight="normal" fill="#1f2329" text-anchor="start" dominant-baseline="alphabetic" x="${x}"><tspan x="${x}" y="${y}"><tspan x="${x}" text-anchor="start">${content}</tspan></tspan></text>`

const EXPORTED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 200"><defs><marker id="connector-arrow-0" markerUnits="userSpaceOnUse" markerWidth="40" markerHeight="40" refX="7" refY="0" orient="auto" overflow="visible"><path d="M 0 0" stroke-width="2"/></marker></defs><g id="c1:1" transform="translate(120, 20)"><path fill="none" stroke="#8f959e" stroke-width="2" marker-end="url(#connector-arrow-0)" stroke-dasharray="0 0 213 7" d="M 0 0 C 110 0 110 1.8e-15 220 0"/><g transform="translate(107, -6.1e-17) translate(-140, -14.136)">${text('约好 &amp; 时间', 8, 20.471)}</g></g><g id="w1:1" transform="translate(0, 60)"><rect x="0" y="0" width="100" height="60" fill="#fef1ce" stroke="none" stroke-width="0"/>${text('先看&lt;库存&gt;', 3, 20)}</g><g id="d1:1" transform="translate(300, 60)"><image x="0" y="0" width="40" height="40" href="https://example.com/needs-login" preserveAspectRatio="xMidYMid slice"/></g></svg>`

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

it('finds the nodes of a whiteboard however they are written down, and none when one is damaged', () => {
  const nodes = [{ id: 'a', type: 'composite_shape', text: { text: '甲 & 乙 <丙>' } }]
  const read = (attributes: string, written: string) =>
    readFeishuBoardFile(`<svg><metadata ${attributes}>${written}</metadata><g/></svg>`)?.nodes
  const escaped = (value: unknown): string =>
    JSON.stringify(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')

  expect(read('id="feishu-whiteboard"', escaped({ nodes }))).toEqual(nodes)
  expect(read(`version="2" id='feishu-whiteboard' lang="zh"`, escaped(nodes))).toEqual(nodes)
  expect(
    read('id="feishu-whiteboard"', `<![CDATA[${JSON.stringify({ data: { nodes } })}]]>`)
  ).toEqual(nodes)

  expect(read('id="feishu-whiteboard"', '{"nodes":[')).toEqual([])
  expect(read('id="feishu-whiteboard"', escaped({ nodes: [...nodes, null] }))).toEqual([])
  expect(read('id="something-else"', escaped({ nodes }))).toBeUndefined()
})

it('finds the pictures of a whiteboard after a formatter changed the quotes', () => {
  const image = { mimeType: 'image/png', base64: 'aGk=' }
  const file = writeFeishuBoardFile(EXPORTED, { nodes: NODES }, new Map([['d1:1', image]]))
  const formatted = file.replace(/<(?!\/|metadata)[^>]*>/g, (tag) => tag.replaceAll('"', "'"))
  expect(formatted).toContain("href='data:image/png;base64,aGk='")
  expect(readFeishuBoardFile(formatted)?.images).toEqual(new Map([['d1:1', image]]))

  const board = readFeishuBoardFile(file)
  expect(board && (() => boardToWrite(board, 'ou_me', new Map()))).toThrow(
    'a picture on it is missing'
  )
})

it('puts the words of a connector on its middle and leaves the line open there', () => {
  const file = writeFeishuBoardFile(EXPORTED, { nodes: NODES }, new Map())
  const [, x, , left] =
    /translate\(([\d.]+), (-?[\d.]+)\) translate\((-[\d.]+), /.exec(file)?.map(Number) ?? []
  const [, holeStart, , holeEnd] =
    / Z M ([\d.]+) (-[\d.]+) L ([\d.]+) /.exec(file)?.map(Number) ?? []
  // From where the line leaves its shape to where the arrow starts.
  expect(file).toContain(' d="M 4 0 C 114 0 100 0 210 0"')
  expect(x).toBeCloseTo((4 + 210) / 2, 0)
  expect(left).toBeCloseTo((holeStart - holeEnd) / 2, 1)
  expect((holeStart + holeEnd) / 2).toBeCloseTo(x, 1)
})

it('draws a connector that is curved in one part and straight in another', () => {
  const mixed = EXPORTED.replace('C 110 0 110 1.8e-15 220 0', 'C 15 0 38 1.8e-15 110 0 L 220 0')
  const file = writeFeishuBoardFile(mixed, { nodes: NODES }, new Map())
  expect(file).toContain(' d="M 4 0 C 19 0 38 0 110 0 C 146.667 0 173.333 0 210 0"')
  // Its words stand halfway, counted in parts.
  expect(/translate\(([\d.]+), [\d.]+\) translate\(-/.exec(file)?.[1]).toBe('110')
})

it('keeps the words of a note, and the rest of its whiteboard, when the node is not whole', () => {
  const wordsOf = (text: object): string => {
    const nodes = [{ ...NODES[1], text }, NODES[2]]
    const file = writeFeishuBoardFile(EXPORTED, { nodes }, new Map())
    const note = /<g id="w1:1"[\s\S]*?<\/g>/.exec(file)?.[0] ?? ''
    return note.replace(/<[^>]*>/g, '')
  }
  const paragraph = (text: string, more = {}) => ({
    ...more,
    elements: [{ text_element: { text } }]
  })
  const richText = { paragraphs: [paragraph('先看'), paragraph('库存')] }

  expect(wordsOf({ rich_text: richText })).toBe('先看库存')
  expect(wordsOf({ text: '', rich_text: richText })).toBe('先看库存')
  // As exported: here the node has nothing to say about its words.
  expect(wordsOf({})).toBe('先看&lt;库存&gt;')

  const numbered = (indent: number, list_begin_index: number) =>
    paragraph('甲', { paragraph_type: 2, indent, list_begin_index })
  const paragraphs = [numbered(-1, 0.5), numbered(2.5, -7), numbered(1e12, 1e12), numbered(2, 3)]
  expect(wordsOf({ rich_text: { paragraphs } })).toBe('1. 甲2. 甲3. 甲iv. 甲')
})

it('draws what nodes leave out for Feishu to read, and puts the nodes around it', () => {
  const line = (id: string, width: number, d: string) =>
    `<g id="${id}" transform="translate(40, 30)"><path fill="none" stroke="#e3b587" stroke-width="${width}" marker-end="url(#connector-arrow-0)" d="${d}"/></g>`
  const ring = `<g id="o1:1" transform="translate(200, 30)"><ellipse fill="#ffffff" stroke="#2ea121" stroke-width="3" cx="20" cy="20" rx="20" ry="20"/></g>`
  const marker = /<marker.*<\/marker>/.exec(EXPORTED)?.[0]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><defs>${marker}</defs>${line('c1:1', 16, 'M 0 0 L 100 0')}${line('c1:2', 2, 'M 0 0 C 50 0 50 60 100 60')}${line('c1:3', 2, 'M 0 0 L 100 0')}${ring}${line('c1:4', 16, 'M 0 0 L 100 0')}</svg>`
  const connector = (id: string, z_index: number, shape: string, height: number) => ({
    id,
    type: 'connector',
    x: 40,
    y: 30,
    width: 100,
    height,
    z_index,
    text: {},
    style: { border_width: 'narrow', border_style: 'solid' },
    connector: {
      shape,
      start: { arrow_style: 'none', position: { x: 40, y: 30 } },
      end: { arrow_style: 'line_arrow', position: { x: 140, y: 30 + height } }
    }
  })
  const grouped = { ...connector('c1:4', 0, 'straight', 0), parent_id: 'n1:1' }
  const nodes = [
    connector('c1:1', 0, 'straight', 0),
    { ...NODES[1], z_index: 1 },
    connector('c1:2', 2, 'curve', 60),
    connector('c1:3', 3, 'straight', 0),
    { ...NODES[2], z_index: 4 },
    {
      id: 'o1:1',
      type: 'composite_shape',
      x: 200,
      y: 30,
      width: 40,
      height: 40,
      z_index: 5,
      composite_shape: { type: 'ellipse' }
    },
    { ...NODES[2], id: 'd1:2', z_index: 6, image: { token: '<svg><path d="M0 0"/></svg>' } },
    { id: 'n1:1', type: 'group', width: 100, height: 1, z_index: 7, children: ['c1:4'] },
    grouped
  ]
  const image = { mimeType: 'image/png', base64: 'aGk=' }
  const file = writeFeishuBoardFile(svg, { nodes }, new Map([['d1:1', image]]))
  const board = readFeishuBoardFile(file)
  if (!board) {
    throw new Error('not a whiteboard')
  }
  const tokens = new Map([['d1:1', 'on-the-new-board']])
  const { drawing, nodes: written } = boardToWrite({ ...board, svg: file }, 'ou_me', tokens)

  // From end to end, with the arrow as the export has it, or Feishu takes neither for what it is.
  expect(drawing.match(/<(?:path|ellipse)\b[^>]*\sstroke="#[^>]*>/g)).toEqual([
    '<path stroke-linecap="round" fill="none" stroke="#e3b587" stroke-width="16" marker-end="url(#connector-arrow-0)" d="M 0 0 L 100 0"/>',
    '<path stroke-linecap="round" fill="none" stroke="#e3b587" stroke-width="2" marker-end="url(#connector-arrow-0)" d="M 0 0 C 50 0 50 60 100 60"/>',
    '<ellipse cx="20" cy="20" rx="20" ry="20" fill="#ffffff" stroke="#2ea121" stroke-width="3"/>'
  ])
  expect(drawing).toContain('<marker id="connector-arrow-0"')
  expect(drawing).not.toContain('scale(')
  expect(written).toMatchObject([
    { id: 'w1:1', type: 'sticky_note', z_index: 1, sticky_note: { user_id: 'ou_me' } },
    { id: 'c1:3', type: 'connector', z_index: 3, connector: { shape: 'straight' } },
    { id: 'd1:1', type: 'image', z_index: 4, image: { token: 'on-the-new-board' } },
    { id: 'd1:2', type: 'svg', z_index: 6, svg: { svg_code: '<svg><path d="M0 0"/></svg>' } },
    { id: 'n1:1', type: 'group', z_index: 7 },
    // A drawing cannot put anything into a group.
    { id: 'c1:4', type: 'svg', z_index: 0, parent_id: 'n1:1', x: -12, y: -22, width: 204 }
  ])
  expect(written[1]).not.toHaveProperty('text')
  expect(JSON.stringify(written[5])).toContain('id=\\"connector-arrow-0-c1-4\\"')
})
