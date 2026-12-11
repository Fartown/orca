import { compactRecipeOptions } from '../source-control/ai/generation/commit-message-generation-options'
import type {
  CommitMessageAgentSpec,
  CommitMessageModel
} from '../source-control/ai/generation/commit-message-agent-spec'

function readText(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  return typeof value === 'string' ? value.trim() : ''
}

/** `traecli models --json`: `-m` and ACP take `config_name`; `name` is the picker label. */
export function parseTraeModels(stdout: string): CommitMessageModel[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) {
    return []
  }
  const seen = new Set<string>()
  const models: CommitMessageModel[] = []
  for (const entry of parsed) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue
    }
    const record: Record<string, unknown> = { ...entry }
    const id = readText(record, 'config_name') || readText(record, 'name')
    if (!id || seen.has(id)) {
      continue
    }
    seen.add(id)
    const description = readText(record, 'description')
    const contextWindow = record.context_window
    models.push({
      id,
      label: readText(record, 'name') || id,
      ...(description ? { description } : {}),
      ...(typeof contextWindow === 'number' && contextWindow > 0
        ? { contextWindowTokens: contextWindow }
        : {})
    })
  }
  return models
}

/** TRAE's own widening flags; the rest are Codex's and stripped by the Codex branch. */
export function stripTraePolicyArgs(args: string[]): string[] {
  return compactRecipeOptions(args, ['--permission-mode']).filter((token) => token !== '-y')
}

// `traecli exec` is Codex's exec: stdin prompt, read-only sandbox, nothing persisted.
export const TRAE_COMMIT_MESSAGE_AGENT_SPEC: CommitMessageAgentSpec = {
  id: 'trae',
  modelFlag: [{ aliases: ['--model', '-m'] }, { aliases: ['-c', '--config'], configKey: 'model' }],
  effortFlag: [{ aliases: ['-c', '--config'], configKey: 'model_reasoning_effort' }],
  label: 'TRAE CLI',
  binary: 'traecli',
  promptDelivery: 'stdin',
  buildArgs: ({ model, thinkingLevel }) => [
    'exec',
    '--ephemeral',
    '--skip-git-repo-check',
    '-s',
    'read-only',
    ...(model && model !== 'default' ? ['--model', model] : []),
    ...(thinkingLevel ? ['-c', `model_reasoning_effort=${thinkingLevel}`] : [])
  ],
  singletonOptions: [['--model', '-m']],
  modelSource: 'dynamic',
  modelDiscovery: { binary: 'traecli', args: ['models', '--json'], parse: parseTraeModels },
  // The account decides which models exist, so the CLI's own default comes first.
  models: [{ id: 'default', label: 'Config default' }],
  defaultModelId: 'default'
}
