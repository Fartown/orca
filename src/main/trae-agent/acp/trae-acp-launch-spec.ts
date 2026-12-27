import { join } from 'node:path'
import { z } from 'zod'
import { ACP_CHAT_COMMAND_IGNORING_TERMINAL } from '../../../shared/agent-launch/catalog/acp-chat-command-display'
import type { AgentSessionModelOption } from '../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { agentSessionSetupFor } from '../../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { directoryAccountBinding } from '../../acp/launch/acp-account-binding'
import type { AcpInstructionsDelivery } from '../../acp/launch/acp-instructions'
import type { AcpLaunchSpec } from '../../acp/launch/acp-launch-contract'
import {
  resumeInvocationAfterMarker,
  type StructuredAgentSessionHistory
} from '../../native-chat/conversation-adoption/structured-agent-cli-conversations'
import { traeCliDataDir, traeConfigTomlPath } from '../trae-home-paths'
import { TRAE_TRANSCRIPT_IMPORT } from '../trae-transcript-import'
import { TRAE_ACP_DIALECT } from './trae-acp-dialect'

const CHAT_COMMAND = ACP_CHAT_COMMAND_IGNORING_TERMINAL.trae

// Chats and terminals share one rollout store and session ids; `traecli fork` has no `resume` marker.
const TRAE_SESSION_HISTORY: StructuredAgentSessionHistory = {
  rowAgents: ['trae'],
  rowSessionId: (link) => link.handle.nativeId,
  parseResumeArgs: (args) => resumeInvocationAfterMarker(args, ['resume'])
}

// 0.221.0 takes `systemPrompt` (append, text only) on session/new and every reopen.
const TRAE_INSTRUCTIONS: AcpInstructionsDelivery = {
  eachStart: true,
  launch: async ({ text }) => ({
    systemPrompt: { mode: 'append', content: [{ type: 'text', text }] }
  })
}

const TraeModelListing = lazyZodSchema(() =>
  z.array(z.looseObject({ name: z.string().min(1), description: z.string().optional() }))
)

/** Parses `traecli models --json`; the chat server's model option takes each row's `name`. */
export function parseTraeModelListing(stdout: string): AgentSessionModelOption[] {
  const models = new Map<string, AgentSessionModelOption>()
  // One name can repeat across providers; the chat server lists it once.
  for (const { name, description } of TraeModelListing.parse(JSON.parse(stdout))) {
    if (!models.has(name)) {
      models.set(name, {
        id: name,
        label: name,
        ...(description ? { description } : {}),
        isDefault: false,
        efforts: [],
        effortsKnown: false
      })
    }
  }
  return [...models.values()]
}

export const TRAE_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'trae',
  command: CHAT_COMMAND.command,
  // The terminal Command setting may carry TUI flags `acp serve` does not take.
  ignoreAgentCommandSetting: true,
  args: () => [...CHAT_COMMAND.args],
  env: {},
  dialect: TRAE_ACP_DIALECT,
  loginCommand: agentSessionSetupFor('trae')?.loginCommand ?? [],
  // The sign-in, sessions and state live under TRAECLI_HOME (default `$TRAE_HOME/cli`).
  account: directoryAccountBinding('TRAECLI_HOME', (homePath, env) =>
    traeCliDataDir(env, homePath)
  ),
  installDirectories: ({ homePath }) => [join(homePath, '.local', 'bin')],
  // First release checked to serve ACP with load, resume and systemPrompt.
  minimumVersions: ['0.221.0'],
  // TRAE enforces its modes; a new session starts on traecli.toml's own mode until one is set.
  permissionModeConfig: {
    values: { ask: 'default', auto: 'auto', 'full-access': 'bypass_permissions' },
    reopenReportsEnforcedMode: true,
    checkAutoOffered: true
  },
  modelDiscovery: {
    kind: 'command',
    args: ['models', '--json'],
    parse: parseTraeModelListing,
    listingNamesConfiguredModel: false
  },
  // Provider and sign-in changes change the listing.
  modelConfigFiles: ({ env, homePath }) => {
    const host = { ...process.env, ...env }
    return [traeConfigTomlPath(host, homePath), join(traeCliDataDir(host, homePath), 'auth.json')]
  },
  instructions: TRAE_INSTRUCTIONS,
  compaction: true,
  transcriptImport: TRAE_TRANSCRIPT_IMPORT,
  sessionHistory: TRAE_SESSION_HISTORY,
  // session/resume reopens without replaying history Orca's journal already holds.
  resumePreference: 'resume',
  // No session/delete: a naming task's session would land in the user's TRAE history.
  keepsEverySession: true
}
