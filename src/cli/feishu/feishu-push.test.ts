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

/** Feishu as far as a push sees it; `answer` says what is not as usual. */
function lark(
  boards: readonly string[],
  answer: (command: string, args: readonly string[]) => unknown = () => undefined
): LarkCli {
  const usual = async (command: string, args: readonly string[]): Promise<unknown> => {
    const valueOf = (name: string): string => args[args.indexOf(name) + 1]
    switch (command) {
      case '+create':
        return {
          document: {
            document_id: 'doc',
            url: 'https://example.com/docx/doc',
            new_blocks: boards.map((token) => ({ block_type: 'whiteboard', block_token: token }))
          }
        }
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

it('writes to no whiteboard when it cannot tell which is which', async () => {
  const markdown = '```mermaid\ngraph TD\n```\n\n```plantuml\n@startuml\n```\n'
  const answers = (unreadable: string): LarkCli =>
    lark(['one', 'made by Feishu', 'two'], (command, args) => {
      if (command === '+export' && args.includes(unreadable)) {
        throw new Error('busy')
      }
      return command === '+export'
        ? args.includes('made by Feishu')
          ? { nodes: [{ id: 'a' }] }
          : { msg: 'whiteboard is empty' }
        : undefined
    })
  expect(await push(answers('one'), markdown)).toEqual([
    'whiteboard 1: left blank, because Feishu made others besides it',
    'whiteboard 2: left blank, because Feishu made others besides it'
  ])
  expect(written).toEqual({})

  expect(await push(answers('none'), markdown)).toEqual([])
  expect(written).toEqual({ one: 'mermaid:graph TD', two: 'plantuml:@startuml' })
})
