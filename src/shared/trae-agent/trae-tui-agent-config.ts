import type { TuiAgentConfigSource } from '../agent-launch/catalog/tui-agent-config-types'

/** TRAE CLI 0.221.0 is a Codex derivative, so its terminal launch mirrors Codex's. */
export const TRAE_TUI_AGENT_CONFIG: TuiAgentConfigSource = {
  // Use the unique traecli alias; an unrelated open-source trae-agent project also installs trae-cli.
  detectCmd: 'traecli',
  promptInjectionMode: 'argv',
  // clap reads `exec`/`help` as subcommands and `-…` as flags unless -- ends the options.
  argvPromptSeparator: '--',
  windowsInputRecordPasteNewline: 'alt-enter',
  // Orca pre-trusts the folder in traecli.toml so the "Folder access" menu cannot eat the paste.
  preflightTrust: 'trae',
  // Its OSC 7501 idle report arrives exactly when the `❯` composer accepts a paste.
  draftPasteReadySignal: 'trae-composer-prompt',
  draftPasteReadyTimeoutMs: 20_000,
  // Like Codex, its composer can paint before Enter is live.
  submitRetryDelayMs: 1200
}
