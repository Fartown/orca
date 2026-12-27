import type { SlashCommandSuggestion } from '../native-chat/input/commands/native-chat-slash-commands'

// TRAE CLI forks Codex's TUI; keep only Codex rows TRAE CLI 0.221.0 also lists and that name no Codex product.
const TRAE_COMMANDS_SHARED_WITH_CODEX: ReadonlySet<string> = new Set([
  'model',
  'keymap',
  'experimental',
  'approve',
  'memories',
  'review',
  'rename',
  'resume',
  'fork',
  'archive',
  'delete',
  'init',
  'compact',
  'plan',
  'goal',
  'side',
  'raw',
  'diff',
  'mention',
  'status',
  'title',
  'statusline',
  'theme',
  'mcp',
  'plugins',
  'feedback',
  'ps',
  'clear'
])

export function traeSlashCommands(
  codexCommands: readonly SlashCommandSuggestion[]
): readonly SlashCommandSuggestion[] {
  return codexCommands.filter((command) => TRAE_COMMANDS_SHARED_WITH_CODEX.has(command.name))
}
