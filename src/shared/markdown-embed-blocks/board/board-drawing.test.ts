// @vitest-environment happy-dom
import { expect, test } from 'vitest'
import { readBoardDrawing } from './board-drawing'
import { readBoardNodes } from './board-nodes'

test('a drawing keeps what it draws and loses everything that could run in the page', () => {
  const root = readBoardDrawing(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10" onload="go()">
      <script>go()</script>
      <foreignObject width="5" height="5"><iframe src="https://example.com"></iframe></foreignObject>
      <a id="split" href=" java&#10;script:go()"><rect width="5" height="5" fill="red" onclick="go()"/></a>
      <a id="upper" xlink:href="JAVASCRIPT:go()"><text>label</text></a>
      <a id="page" href="data:text/html,hello"><text>page</text></a>
      <a id="kept" href="https://example.com/javascript:guide"><text>docs</text></a>
      <g id="moves"><set attributeName="href" to="javascript:go()"/></g>
      <image id="picture" href="data:image/png;base64,AAAA" width="5" height="5"/>
    </svg>`
  )
  const attribute = (selector: string, name: string): string | null | undefined =>
    root?.querySelector(selector)?.getAttribute(name)

  expect(root?.querySelectorAll('script, iframe')).toHaveLength(0)
  expect(root?.hasAttribute('onload')).toBe(false)
  expect(attribute('rect', 'onclick')).toBe(null)
  expect(attribute('#split', 'href')).toBe(null)
  expect(attribute('#upper', 'xlink:href')).toBe(null)
  expect(attribute('#page', 'href')).toBe(null)
  expect(attribute('set', 'to')).toBe(null)
  expect(attribute('rect', 'fill')).toBe('red')
  expect(attribute('#kept', 'href')).toBe('https://example.com/javascript:guide')
  expect(attribute('#picture', 'href')).toBe('data:image/png;base64,AAAA')
  expect(root?.getAttribute('viewBox')).toBe('0 0 10 10')
})

test('an exported whiteboard says what its nodes hold and which node each one is under', () => {
  const board = {
    nodes: [
      { id: 'o1:1', type: 'composite_shape', text: { text: 'a < b & c' } },
      { id: 's1:1', type: 'section', section: { title: 'Plan' } },
      {
        id: 'c1:1',
        type: 'connector',
        parent_id: 's1:1',
        connector: { captions: { data: [{ text: 'yes' }, { text: 'no' }] } }
      },
      { id: 'm1:2', type: 'mind_map', mind_map: { parent_id: 'm1:1' }, text: { text: 'leaf' } },
      { id: 'n1:1', type: 'group', width: 220, height: 50 },
      { type: 'group' }
    ]
  }
  const written = JSON.stringify(board).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const svg = (metadata: string): string =>
    `<svg xmlns="http://www.w3.org/2000/svg">${metadata}<g id="o1:1"/></svg>`

  expect(
    Object.fromEntries(
      readBoardNodes(svg(`<metadata id="feishu-whiteboard">${written}</metadata>`))
    )
  ).toEqual({
    'o1:1': { text: 'a < b & c', parent: null },
    's1:1': { text: 'Plan', parent: null },
    'c1:1': { text: 'yes\nno', parent: 's1:1' },
    'm1:2': { text: 'leaf', parent: 'm1:1' },
    'n1:1': { text: '', parent: null, group: { width: 220, height: 50 } }
  })
  expect(readBoardNodes(svg('')).size).toBe(0)
  expect(readBoardNodes(svg('<metadata id="feishu-whiteboard">{"nodes":[</metadata>')).size).toBe(0)
})
