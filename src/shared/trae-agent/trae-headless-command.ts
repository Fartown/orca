// clap reads the first positional as the subcommand; these run once without the TUI.
const TRAE_HEADLESS_SUBCOMMANDS: ReadonlySet<string> = new Set(['exec', 'e', 'review'])

// Root options that take a separate value, so that value is never read as the subcommand.
const TRAE_VALUE_OPTIONS: ReadonlySet<string> = new Set([
  '-c',
  '--config',
  '--enable',
  '--disable',
  '--remote',
  '--remote-auth-token-env',
  '--disabled-tool',
  '--worktree-base',
  '--worktree-mode',
  '--session-id',
  '--shell-tool-timeout',
  '-i',
  '--image',
  '-m',
  '--model',
  '-p',
  '--profile',
  '--permission-mode',
  '-s',
  '--sandbox',
  '-C',
  '--cd',
  '--add-dir',
  '-a',
  '--ask-for-approval',
  '--allowed-tool',
  '--disallowed-tool'
])

/** `traecli exec …` / `traecli review …`; tokens[0] is the binary and `--` makes the rest a prompt. */
export function isTraeHeadlessOneShotCommand(tokens: readonly string[]): boolean {
  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token === '--') {
      return false
    }
    if (token.startsWith('-')) {
      if (TRAE_VALUE_OPTIONS.has(token)) {
        index += 1
      }
      continue
    }
    return TRAE_HEADLESS_SUBCOMMANDS.has(token)
  }
  return false
}
