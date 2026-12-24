import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { z } from 'zod'
import { McpCommandNotFoundError, prepareMcpCommandLaunch } from '../mcp/mcp-command-launch'
import { RuntimeClientError } from '../runtime/connection/types'

const TIMEOUT_MS = 10 * 60_000
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024
const LOGIN = 'lark-cli auth login --domain docs,drive'

const failure = z.looseObject({
  type: z.string().optional(),
  message: z.string().optional(),
  hint: z.string().optional(),
  missing_scopes: z.array(z.string()).optional()
})
const reply = z.looseObject({ error: failure.optional() })
const loginStatus = z.looseObject({
  identities: z.looseObject({ user: z.looseObject({ openId: z.string() }) })
})

/** Feishu's own command line on this computer, with the account it is logged in with. */
export type LarkCli = {
  /** The only folder it reads files from and writes them to. */
  folder: string
  run<T>(args: readonly string[], data: z.ZodType<T>): Promise<T>
  /** How Feishu knows the account. */
  account(): Promise<string>
}

export const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

function explain({ type = '', message, hint, missing_scopes }: z.infer<typeof failure>) {
  if (type === 'config') {
    return new RuntimeClientError(
      'feishu_not_ready',
      `lark-cli is not set up on this computer. Run \`lark-cli config init --new\` and open the link it prints, then run \`${LOGIN}\` and try again.`
    )
  }
  if (/^auth/i.test(type)) {
    const login = missing_scopes?.length
      ? `lark-cli auth login --scope "${missing_scopes.join(' ')}"`
      : LOGIN
    return new RuntimeClientError(
      'feishu_not_ready',
      `lark-cli is not logged in to Feishu, or may not do this yet. Run \`${login}\`, agree in the browser, and try again. (${message ?? type})`
    )
  }
  return new RuntimeClientError(
    'feishu_failed',
    ['Feishu refused this:', message ?? 'no reason given', hint].filter(Boolean).join(' ')
  )
}

/** The JSON in what a command printed; anything it says around it is not for programs. */
function readReply(printed: string): z.infer<typeof reply> | null {
  const start = printed.indexOf('{')
  const end = printed.lastIndexOf('}')
  try {
    return reply.safeParse(JSON.parse(printed.slice(start, end + 1))).data ?? null
  } catch {
    return null
  }
}

/** Gives `work` lark-cli and a folder of its own, which is gone afterwards. */
export async function withLarkCli<T>(work: (lark: LarkCli) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), 'orca-feishu-'))
  const call = async <T>(args: readonly string[], answer: z.ZodType<T>): Promise<T> => {
    const { stdout, stderr, timedOut } = await runProcess({
      ...prepareLarkCli(args, folder),
      cwd: folder,
      timeoutMs: TIMEOUT_MS,
      maxOutputBytes: MAX_OUTPUT_BYTES
    })
    const printed = readReply(stdout) ?? readReply(stderr)
    if (printed?.error) {
      throw explain(printed.error)
    }
    const parsed = answer.safeParse(printed)
    if (!parsed.success) {
      const said = timedOut ? 'it took too long' : stderr.trim().slice(0, 500)
      throw new RuntimeClientError(
        'feishu_failed',
        `lark-cli ${args.slice(0, 2).join(' ')} did not answer as expected${said ? `: ${said}` : '.'}`
      )
    }
    return parsed.data
  }
  let account: Promise<string> | null = null
  try {
    return await work({
      folder,
      run: async (args, data) => (await call([...args, '--as', 'user'], z.object({ data }))).data,
      account: () =>
        (account ??= call(['auth', 'status'], loginStatus).then(
          ({ identities }) => identities.user.openId
        ))
    })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

function prepareLarkCli(args: readonly string[], cwd: string) {
  try {
    return prepareMcpCommandLaunch({ command: 'lark-cli', args: [...args], env: {} }, cwd)
  } catch (error) {
    if (error instanceof McpCommandNotFoundError) {
      throw new RuntimeClientError(
        'feishu_not_ready',
        `lark-cli is not installed on this computer. Run \`npm install -g @larksuite/cli\`, then \`lark-cli config init --new\` and \`${LOGIN}\`, and try again.`
      )
    }
    throw error
  }
}
