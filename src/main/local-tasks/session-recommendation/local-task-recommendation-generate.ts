import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { isNamingOnlyTextAgent } from '../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { LOCAL_COMMIT_MESSAGE_HOST_KEY } from '../../../shared/source-control/ai/generation/commit-message-host-key'
import { normalizeSourceControlActionRecipe } from '../../../shared/source-control/ai/recipes/source-control-ai-actions'
import { resolveSourceControlActionRecipe } from '../../../shared/source-control/ai/source-control-ai-operation-policy'
import { resolveSourceControlAiForOperation } from '../../../shared/source-control/ai/source-control-ai-operation-resolution'
import { normalizeSourceControlAiSettings } from '../../../shared/source-control/ai/settings/source-control-ai-settings'
import type { TextGenerationFailureFields } from '../../../shared/text-generation/text-generation-failure-copy'
import type { LocalTaskRecommendationFailureCode } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-output'
import { resolveGenerationTarget } from '../../agent-hooks/first-work/first-work-generation-target'
import { chatNamingAgentTarget } from '../../runtime/agent-session/naming/structured-chat-naming-agent-launch'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { runGenerationRequest } from '../../text-generation/agent-generation-request'
import type { CommitMessageAgentEnvironmentResolvers } from '../../text-generation/execution/commit-message-agent-environment'
import { spawnSourceControlAgent } from '../../text-generation/execution/source-control-agent-launch'
import { cancelLocalGeneration } from '../../text-generation/execution/source-control-generation-lanes'
import type { SpawnSourceControlAgent } from '../../text-generation/source-control-text-generation-types'
import type {
  LocalTaskRecommendationGenerated,
  LocalTaskRecommendationGeneration
} from './local-task-recommendation-ports'

const OPERATION = 'task-recommendation'

// Why: as for chat names (structured-chat-naming-runtime.ts), these CLIs keep every run in the
// user's own history, and grok and antigravity name chats natively; the host default runs instead.
const SESSION_AGENT_EXCLUDED = new Set([
  'copilot',
  'kimi',
  'cursor',
  'hermes',
  'kiro',
  'goose',
  'aug',
  'kilo',
  'mimo-code',
  'gemini',
  'droid',
  'qwen-code',
  'cline',
  'devin',
  'codebuddy',
  'dsh',
  'grok',
  'antigravity'
])

const SIGN_IN = /log ?in|sign ?in|authenticat|unauthori[sz]ed|api key|credential/i

export type LocalTaskRecommendationGenerateDeps = {
  settings: () => ReturnType<RuntimeStore['getSettings']>
  chatRecord: (sessionId: string) => AgentSessionRecord | null
  resolveNamingEnvironment: (agent: string) => Promise<Record<string, string>>
  getAgentEnvResolvers: () => CommitMessageAgentEnvironmentResolvers | undefined
  spawnAgent?: SpawnSourceControlAgent
}

function failureCode(result: TextGenerationFailureFields): LocalTaskRecommendationFailureCode {
  const code = result.errorCode ?? ''
  if (code === 'timedOut') {
    return 'timeout'
  }
  if (code === 'agentBinaryNotFound') {
    return 'agent_not_found'
  }
  if (/^(agentCouldNotStart|agentFailedToStart|promptTooLarge|windowsBatch)/.test(code)) {
    return 'agent_start_failed'
  }
  if (/Unsupported$|^agentCannot|CustomCommandEmpty$|^commandTemplateEmpty/.test(code)) {
    return 'agent_unsupported'
  }
  if (/^(noModelForAgent|planModel|planThinking)/.test(code)) {
    return 'agent_unavailable'
  }
  if (code.startsWith('empty')) {
    return 'invalid_output'
  }
  return SIGN_IN.test(`${result.error}\n${result.errorDetail ?? ''}`)
    ? 'not_signed_in'
    : 'agent_failed'
}

/**
 * Runs one analysis prompt on this host. The agent follows the chat naming rule (the session's
 * own agent unless "Chat names" picks one), and the library's `recommendAgent` preference wins
 * over both. The lane is the recommendation id, so stopping one leaves every other run alone.
 */
export async function generateLocalTaskRecommendation(
  input: LocalTaskRecommendationGeneration,
  deps: LocalTaskRecommendationGenerateDeps
): Promise<LocalTaskRecommendationGenerated> {
  const current = deps.settings()
  const recipe = resolveSourceControlActionRecipe({
    settings: current,
    actionId: 'conversationName'
  })
  const preference = input.preference
  const sessionAgent =
    !preference && !recipe.agentId && !recipe.agentArgs?.trim() && input.agent
      ? SESSION_AGENT_EXCLUDED.has(input.agent)
        ? null
        : input.agent
      : null
  const agentId = preference?.agentId ?? sessionAgent
  const source = normalizeSourceControlAiSettings(current.sourceControlAi, current.commitMessageAi)
  const settings = agentId
    ? {
        ...current,
        sourceControlAi: {
          ...source,
          actions: {
            ...source.actions,
            // Why drop args: they were written for the chat-naming agent, not another one.
            conversationName: normalizeSourceControlActionRecipe({
              ...recipe,
              agentId,
              ...(agentId === recipe.agentId ? {} : { agentArgs: undefined })
            })
          }
        }
      }
    : current
  const resolved = resolveSourceControlAiForOperation({
    settings,
    operation: 'conversationName',
    discoveryHostKey: LOCAL_COMMIT_MESSAGE_HOST_KEY
  })
  if (!resolved.ok) {
    return { ok: false, code: failureCode(resolved), agent: agentId, model: null }
  }
  const params = {
    ...resolved.value.params,
    ...(preference?.model ? { model: preference.model } : {}),
    ...(preference?.thinkingLevel ? { thinkingLevel: preference.thinkingLevel } : {})
  }
  const facts = { agent: params.agentId, model: params.model || null }
  if (isNamingOnlyTextAgent(params.agentId)) {
    return { ok: false, code: 'agent_unsupported', ...facts }
  }
  const record = input.chatSessionId ? deps.chatRecord(input.chatSessionId) : null
  // Why the chat's own launch: its account home is where that agent is signed in.
  const target =
    sessionAgent && record && record.provider === params.agentId
      ? await chatNamingAgentTarget(record, input.cwd, deps.resolveNamingEnvironment, current)
      : await resolveGenerationTarget(input.cwd, params.agentId, deps)
  if (!target || target.kind !== 'local') {
    return { ok: false, code: 'agent_unavailable', ...facts }
  }
  const result = await runGenerationRequest({
    params,
    prompt: input.prompt,
    target: { ...target, laneId: input.id },
    operation: OPERATION,
    spawnAgent: deps.spawnAgent ?? spawnSourceControlAgent
  })
  if (result.success) {
    return { ok: true, rawOutput: result.rawOutput, ...facts }
  }
  return { ok: false, code: result.canceled ? 'canceled' : failureCode(result), ...facts }
}

export function cancelLocalTaskRecommendationGeneration(id: string, cwd: string): void {
  cancelLocalGeneration(OPERATION, cwd, id)
}
