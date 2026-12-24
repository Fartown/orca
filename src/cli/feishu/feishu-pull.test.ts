import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as FileOperations from '../../shared/file-write/windows-retry-file-operations'
import { pullFeishuDocument, type FeishuPullResult } from './feishu-pull'
import type { LarkCli } from './lark-cli'
import { saveTogether } from './save-together'

/** The name of a file that cannot be replaced, as one another program holds open on Windows. */
const locked = vi.hoisted(() => ({ name: '' }))
vi.mock('../../shared/file-write/windows-retry-file-operations', async (importOriginal) => {
  const original = await importOriginal<typeof FileOperations>()
  const rename: typeof original.renameFileWithWindowsRetryAsync = async (
    source,
    target,
    ...rest
  ) => {
    if (locked.name && source.endsWith('.new') && target.endsWith(locked.name)) {
      throw new Error(`${locked.name} is in use`)
    }
    return original.renameFileWithWindowsRetryAsync(source, target, ...rest)
  }
  return { ...original, renameFileWithWindowsRetryAsync: rename }
})

let folder: string
let into: string

beforeEach(async () => {
  locked.name = ''
  folder = await mkdtemp(join(tmpdir(), 'orca-feishu-pull-'))
  into = join(folder, 'docs')
  await mkdir(join(folder, 'lark'))
})

afterEach(() => rm(folder, { recursive: true, force: true }))

const CONTENT =
  '<p>新的</p><whiteboard token="one"></whiteboard><html5-block data-ref="page"></html5-block>'

function pull(
  title: string,
  {
    overwrite = false,
    whenAsked = async () => {}
  }: Partial<{
    overwrite: boolean
    whenAsked: () => Promise<unknown>
  }> = {},
  content = CONTENT
): Promise<FeishuPullResult> {
  const answers: Record<string, unknown> = {
    '+fetch': {
      document: {
        document_id: 'doc',
        content: `<title>${title}</title>${content}`,
        reference_map: { 'html5-block': { page: { path: '@page.html' } } }
      }
    },
    raw: { nodes: [{ id: 'a', type: 'svg' }] },
    svg: { svg_content: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }
  }
  const lark: LarkCli = {
    folder: join(folder, 'lark'),
    account: async () => 'someone',
    run: async (args, data) => {
      if (args[1] === '+export') {
        await whenAsked()
      }
      return data.parse(answers[args[1] === '+export' ? args[5] : args[1]])
    }
  }
  return pullFeishuDocument(lark, { link: 'link', into, overwrite })
}

const read = (...path: string[]): Promise<string> => readFile(join(into, ...path), 'utf8')

it('saves a document and what it shows, and lists the page Feishu announced but did not send', async () => {
  const { file, leftInFeishu, ...counts } = await pull('CON.月报 #1 5%20')
  expect(file).toBe(join(into, '_CON.月报 #1 5 20.md'))
  expect(counts).toEqual({ boards: 1, pages: 0, images: 0 })
  expect(leftInFeishu).toEqual(['page 1: Feishu did not send it'])
  expect(await read('_CON.月报 #1 5 20.md')).toContain(
    '<whiteboard type="svg" path="@./_CON.月报 #1 5 20/board-1.svg"></whiteboard>'
  )
  expect((await readdir(into, { recursive: true })).toSorted()).toEqual([
    '_CON.月报 #1 5 20',
    '_CON.月报 #1 5 20.md',
    join('_CON.月报 #1 5 20', 'board-1.svg')
  ])
})

it('never writes over a file without leave, even one that came while it was waiting', async () => {
  await mkdir(into)
  const whenAsked = () => writeFile(join(into, '计划.md'), '我的')
  await expect(pull('计划', { whenAsked })).rejects.toMatchObject({ code: 'file_exists' })
  expect(await readdir(into)).toEqual(['计划.md'])
  expect(await read('计划.md')).toBe('我的')
})

it('creates a file only where there is none, and then takes back the ones before it', async () => {
  const files = ['a.md', 'b/c.svg', 'a.md'].map((name) => ({
    path: join(into, name),
    content: name
  }))
  await expect(saveTogether(into, files, false)).rejects.toMatchObject({ code: 'EEXIST' })
  expect(await readdir(into)).toEqual([])
})

it('replaces what an earlier pull saved as a whole or not at all, and nothing else', async () => {
  await mkdir(join(into, '计划'), { recursive: true })
  await writeFile(join(into, '计划.md'), '旧的')
  await writeFile(join(into, '计划', 'board-1.svg'), '旧图')
  await writeFile(join(into, '计划', '笔记.txt'), '我的')

  locked.name = '计划.md'
  await expect(pull('计划', { overwrite: true })).rejects.toThrow('计划.md is in use')
  expect(await read('计划.md')).toBe('旧的')
  expect(await read('计划', 'board-1.svg')).toBe('旧图')

  locked.name = ''
  await pull('计划', { overwrite: true })
  expect(await read('计划.md')).toContain('新的')
  expect(await read('计划', 'board-1.svg')).toContain('<svg')
  expect(await read('计划', '笔记.txt')).toBe('我的')
  expect((await readdir(into)).toSorted()).toEqual(['计划', '计划.md'])
})

it.skipIf(process.platform === 'win32')('does not write through links', async () => {
  const elsewhere = join(folder, 'elsewhere')
  await mkdir(elsewhere)
  await mkdir(into)
  await writeFile(join(elsewhere, 'mine.md'), '我的')

  await symlink(join(elsewhere, 'mine.md'), join(into, '计划.md'))
  await expect(pull('计划', { overwrite: true })).rejects.toMatchObject({ code: 'file_exists' })
  await rm(join(into, '计划.md'))
  await symlink(elsewhere, join(into, '计划'))
  await expect(pull('计划', { overwrite: true })).rejects.toMatchObject({ code: 'file_exists' })

  expect(await readdir(elsewhere)).toEqual(['mine.md'])
  expect(await readFile(join(elsewhere, 'mine.md'), 'utf8')).toBe('我的')
})
