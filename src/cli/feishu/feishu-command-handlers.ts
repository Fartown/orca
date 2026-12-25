import { existsSync } from 'node:fs'
import { resolveCallerFilePath } from '../arguments/caller-file-path'
import { getPresentNonBlankStringFlag } from '../arguments/flags'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { rejectRemoteSelectionFlags } from '../dispatch/remote-selection-flag-rejection'
import { writeStdoutLine } from '../output/stdout-line'
import { RuntimeClientError } from '../runtime/connection/types'
import { pullFeishuDocument } from './feishu-pull'
import { pushMarkdownToFeishu } from './feishu-push'
import { withLarkCli } from './lark-cli'

const textFlag = (ctx: HandlerContext, name: string): string | null =>
  getPresentNonBlankStringFlag(ctx.flags, name) ?? null

function requiredFlag(ctx: HandlerContext, name: string): string {
  const value = textFlag(ctx, name)
  if (value === null) {
    throw new RuntimeClientError('invalid_argument', `Missing <${name}>.`)
  }
  return value
}

function refuseOtherComputers(ctx: HandlerContext): void {
  rejectRemoteSelectionFlags(ctx.flags, 'orca feishu; it works on the files of this computer')
  if (process.env.ORCA_CLI_CWD) {
    throw new RuntimeClientError(
      'invalid_environment',
      'orca feishu works on the files of the computer that runs it, but this shell forwards orca to another one. Run it in a terminal on that computer.'
    )
  }
}

const count = (amount: number, name: string): string =>
  `${amount} ${name}${amount === 1 ? '' : 's'}`

const listed = (title: string, items: readonly string[]): string =>
  items.length > 0 ? [`${title}:`, ...items.map((item) => `- ${item}`)].join('\n') : ''

function print(ctx: HandlerContext, result: unknown, lines: readonly string[]): void {
  writeStdoutLine(
    ctx.json ? JSON.stringify({ ok: true, result }, null, 2) : lines.filter(Boolean).join('\n')
  )
}

/** The token at the end of a folder's or wiki page's link; a token itself stays as it is. */
const tokenOfLink = (link: string): string =>
  link
    .replace(/[?#].*$/, '')
    .split('/')
    .findLast(Boolean) ?? link

export const FEISHU_COMMAND_HANDLERS: Record<string, CommandHandler> = {
  'feishu pull': async (ctx) => {
    refuseOtherComputers(ctx)
    const request = {
      link: requiredFlag(ctx, 'link'),
      into: resolveCallerFilePath(textFlag(ctx, 'out') ?? '.', ctx.cwd),
      overwrite: ctx.flags.get('overwrite') === true
    }
    const result = await withLarkCli((lark) => pullFeishuDocument(lark, request))
    print(ctx, result, [
      `Saved ${result.file}`,
      `With ${count(result.boards, 'whiteboard')}, ${count(result.pages, 'web page')} and ${count(result.images, 'image')}.`,
      listed('Still only in Feishu', result.leftInFeishu)
    ])
  },
  'feishu push': async (ctx) => {
    refuseOtherComputers(ctx)
    const file = resolveCallerFilePath(requiredFlag(ctx, 'file'), ctx.cwd)
    if (!existsSync(file)) {
      throw new RuntimeClientError('file_not_found', `There is no file ${file}.`)
    }
    const folder = textFlag(ctx, 'folder')
    const request = {
      file,
      title: textFlag(ctx, 'title'),
      parent: folder && tokenOfLink(folder)
    }
    const result = await withLarkCli((lark) => pushMarkdownToFeishu(lark, request))
    print(ctx, result, [
      result.url,
      `Made a new document “${result.title}” with ${count(result.boards, 'whiteboard')} and ${count(result.pages, 'web page')}.`,
      listed('Not carried over as it was', result.left)
    ])
  }
}
