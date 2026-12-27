import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { pushMarkdownToFeishu } from './feishu-push'
import type { LarkCli } from './lark-cli'

let folder: string
let written: Record<string, string>

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'orca-feishu-push-'))
  await mkdir(join(folder, 'lark'))
  written = {}
})

afterEach(() => rm(folder, { recursive: true, force: true }))

const PICTURE = 'data:image/png;base64,iVBORw0KGgo='
const board = (nodes: object[], drawing: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg"><metadata id="feishu-whiteboard">${JSON.stringify({ nodes })}</metadata>${drawing}</svg>`

const document = { document_id: 'doc', url: 'https://example.com/docx/doc' }
const blockOf = (token: string) => ({ block_type: 'whiteboard', block_token: token })

/** Feishu as far as a push sees it; `answer` says what is not as usual. */
function lark(
  boards: readonly string[],
  answer: (command: string, args: readonly string[]) => unknown = () => undefined
): LarkCli {
  const usual = async (command: string, args: readonly string[]): Promise<unknown> => {
    const valueOf = (name: string): string => args[args.indexOf(name) + 1]
    switch (command) {
      case '+create':
        return { document: { ...document, new_blocks: boards.map(blockOf) } }
      case '+update': {
        const source = await readFile(join(folder, 'lark', valueOf('--source').slice(1)), 'utf8')
        const before = args.includes('--overwrite')
          ? ''
          : `${written[valueOf('--whiteboard-token')]}+`
        written[valueOf('--whiteboard-token')] = `${before}${valueOf('--input_format')}:${source}`
        return {}
      }
      default:
        throw new Error(`nobody expects ${command}`)
    }
  }
  return {
    folder: join(folder, 'lark'),
    account: async () => 'someone',
    run: async (args, data) => data.parse(answer(args[1], args) ?? (await usual(args[1], args)))
  }
}

async function push(client: LarkCli, markdown: string): Promise<string[]> {
  await writeFile(join(folder, 'note.md'), markdown)
  const request = { file: join(folder, 'note.md'), title: null, parent: null }
  return (await pushMarkdownToFeishu(client, request)).left
}

it('draws a whiteboard from its picture when its nodes cannot go, and says which one it is', async () => {
  const image = { id: 'a', type: 'image', x: 0, y: 0, width: 9, height: 9, image: { token: 'old' } }
  await writeFile(
    join(folder, 'pictures.svg'),
    board([image], `<g id="a"><image href="${PICTURE}"/></g>`)
  )
  const refuses = lark(['one', 'two', 'three'], (command) => {
    if (command === '+media-upload') {
      throw new Error('no more space')
    }
  })
  const left = await push(
    refuses,
    '```mermaid\ngraph TD\n```\n\n<whiteboard path="pictures.svg"></whiteboard>\n\n<whiteboard></whiteboard>\n'
  )
  expect(left).toEqual([
    'whiteboard 2 (pictures.svg): redrawn from its picture, because no more space'
  ])
  expect(written).toEqual({
    one: 'mermaid:graph TD',
    two: `svg:<svg xmlns="http://www.w3.org/2000/svg"><g id="a"><image href="${PICTURE}"/></g></svg>`
  })
})

it('leaves no whiteboard blank for nodes that are damaged, in a file or in Feishu', async () => {
  const [node, drawing] = [{ id: 'a', type: 'svg' }, '<g id="a"><rect width="9" height="9"/></g>']
  await writeFile(join(folder, 'damaged.svg'), board([node, []], drawing))
  const token = 'BoardInFeishu0123456789'
  const answers = lark(['one', 'two'], (command, args) =>
    command !== '+export'
      ? undefined
      : args.includes('raw')
        ? { nodes: [node, { id: 'b' }] }
        : { svg_content: `<svg xmlns="http://www.w3.org/2000/svg">${drawing}</svg>` }
  )
  expect(
    await push(
      answers,
      `<whiteboard path="damaged.svg"></whiteboard>\n\n<whiteboard token="${token}"></whiteboard>\n`
    )
  ).toEqual([
    'whiteboard 1 (damaged.svg): redrawn from its picture, because its nodes are damaged',
    'whiteboard 2: redrawn from its picture, because its nodes are damaged'
  ])
  expect(written.one).toBe(`svg:<svg xmlns="http://www.w3.org/2000/svg">${drawing}</svg>`)
  expect(written.two).toContain('<rect width="9" height="9"/>')
})

it('writes to no whiteboard when it cannot tell which is which', async () => {
  const markdown = '```mermaid\ngraph TD\n```\n\n```plantuml\n@startuml\n```\n'
  /** `drawn` is one that Feishu made by itself. */
  const answers = (boards: string[], unreadable: string, more: object = {}): LarkCli =>
    lark(boards, (command, args) => {
      if (command === '+export' && args.includes(unreadable)) {
        throw new Error('busy')
      }
      return command === '+export'
        ? args.includes('drawn')
          ? { nodes: [{ id: 'a' }] }
          : { msg: 'whiteboard is empty' }
        : command === '+create'
          ? { document: { ...document, new_blocks: boards.map(blockOf) }, ...more }
          : undefined
    })
  const unclear = [
    'whiteboard 1: left blank, because Feishu does not say which of the new ones it is',
    'whiteboard 2: left blank, because Feishu does not say which of the new ones it is'
  ]
  expect(await push(answers(['one', 'drawn', 'two'], 'one'), markdown)).toEqual(unclear)
  const warned = { warnings: ['one is left out'] }
  expect(await push(answers(['one', 'drawn'], 'none', warned), markdown)).toEqual([
    'one is left out',
    ...unclear
  ])
  expect(written).toEqual({})

  const drawings = { one: 'mermaid:graph TD', two: 'plantuml:@startuml' }
  expect(await push(answers(['one', 'drawn', 'two'], 'none'), markdown)).toEqual([])
  expect(written).toEqual(drawings)
  written = {}
  expect(await push(answers(['one', 'two'], 'none', warned), markdown)).toEqual(warned.warnings)
  expect(written).toEqual(drawings)
})
