import type { TerminalAgent } from '../../shared/agent-status/identity/terminal-agent'
import type { WriteSettlement } from '../../shared/terminal/pty/lifecycle/pty-write-settlement'
import type { RuntimeTerminalPromptDelivery } from '../../shared/terminal/runtime/runtime-terminal-send-contract'
import { isCodexFamilyAgent } from '../../shared/trae-agent/codex-family'
import type { OrchestrationCompatibilityTerminalAuthority } from '../runtime/orchestration/terminal-authority/orchestration-compatibility-authority'
import type { AgentPromptBinding } from '../runtime/terminal/input/agent-prompt-receipts'
import { waitForAgentPromptDelay } from '../runtime/terminal/input/agent-prompt-signals'
import type { AgentPromptWritability } from '../runtime/terminal/input/agent-prompt-writability'
import type { RuntimeAgentPromptWriteOptions } from '../runtime/terminal/input/agent-prompt-write-options'
import { assertTerminalInputAdmitted } from '../runtime/terminal/input/terminal-input-admission'
import type { TerminalInputDeps } from '../runtime/terminal/input/terminal-input-contract'
import type { RuntimeVisibleTerminalState } from '../runtime/terminal/records/runtime-terminal-state-records'
import { writeDurableChatComposerPrefix } from './durable-chat-composer-input'
import { durableChatSend } from './durable-chat-send-options'
import {
  captureDurableChatTranscriptBoundary,
  durableChatProviderSession,
  durableChatSubmissionSession,
  type DurableChatSessionRuntime
} from './durable-chat-transcript-boundary'

type ChatComposer = NonNullable<RuntimeAgentPromptWriteOptions['chatComposer']>
type PromptWriteGuard = ReturnType<AgentPromptWritability['createGuard']>

export type DurableChatPromptsHost = {
  sessions: DurableChatSessionRuntime
  readBinding(handle: string): AgentPromptBinding
  hasRestoredReceipt(terminal: OrchestrationCompatibilityTerminalAuthority): boolean
  getPtyAgent(ptyId: string): TerminalAgent | null
  readWaitScreen(ptyId: string): Promise<RuntimeVisibleTerminalState | null | undefined>
  assertInputAdmitted(ptyId: string, source: RuntimeAgentPromptWriteOptions['inputSource']): void
  writeSettled(
    ptyId: string,
    data: string,
    inputKind: RuntimeAgentPromptWriteOptions['inputKind']
  ): WriteSettlement | Promise<WriteSettlement> | undefined
}

export function createDurableChatPrompts(
  deps: TerminalInputDeps,
  readBinding: DurableChatPromptsHost['readBinding']
): DurableChatPrompts {
  const { host, orchestration, records, ptyHost, screens, agents, views, workers } = deps
  return new DurableChatPrompts({
    sessions: {
      getOrchestrationDispatchAuthority: (...args) =>
        orchestration.getOrchestrationDispatchAuthority(...args),
      getExactWorkerProviderSession: (...args) => workers().getExactWorkerProviderSession(...args),
      getAgentProviderSessionRows: (...args) => agents.getAgentProviderSessionRows(...args),
      readObservedAgentStatusPaneIdentityFn: (paneKey) =>
        host.inputs.readObservedAgentStatusPaneIdentity(paneKey),
      getAgentStatusTerminalHandleForPaneKey: (paneKey) =>
        agents.getAgentStatusTerminalHandleForPaneKey(paneKey),
      getAgentStatusOrchestrationContextForPaneKey: (paneKey) =>
        agents.getAgentStatusOrchestrationContextForPaneKey(paneKey),
      getTerminalProcessIncarnation: (...args) => records.getTerminalProcessIncarnation(...args)
    },
    readBinding,
    hasRestoredReceipt: (terminal) =>
      orchestration.orchestrationCallerVerifier.hasRestoredTerminalReceipt(terminal),
    getPtyAgent: (ptyId) => agents.getPtyAgent(ptyId),
    readWaitScreen: (ptyId) => screens.terminalScreens.readForWait(ptyId),
    assertInputAdmitted: (ptyId, source) => assertTerminalInputAdmitted(views, ptyId, source),
    writeSettled: (...args) => ptyHost.ptyController?.writeWithSettlement?.(...args)
  })
}

/** Chat messages typed into a running TUI agent: each lands once, in the session the person sees. */
export class DurableChatPrompts {
  constructor(private readonly host: DurableChatPromptsHost) {}

  /** terminal.send branches on the returned `usesAgentPrompt`, so its durable chat check costs that method no import or statement. */
  vetSend(
    params: { chatComposer?: RuntimeAgentPromptWriteOptions['chatComposer'] },
    requestReceipt: unknown,
    usesAgentPrompt: boolean
  ): boolean {
    durableChatSend.assert(params.chatComposer, !!requestReceipt, usesAgentPrompt)
    return usesAgentPrompt
  }

  promptOptions(chatComposer: RuntimeAgentPromptWriteOptions['chatComposer']) {
    return durableChatSend.promptOptions(chatComposer)
  }

  /** Null for a prompt that did not come from durable chat. */
  attempt(
    handle: string,
    ptyId: string,
    options: RuntimeAgentPromptWriteOptions
  ): DurableChatPromptAttempt | null {
    const { chatComposer } = options
    return chatComposer
      ? new DurableChatPromptAttempt(this.host, handle, ptyId, options, chatComposer)
      : null
  }

  verifyRestoredProviderSession(
    handle: string,
    ptyId: string,
    processIncarnation: string,
    sessionId: string,
    submittedAt: number
  ): boolean {
    const { sessions } = this.host
    try {
      const binding = this.host.readBinding(handle)
      if (binding.ptyId !== ptyId || binding.processIncarnation !== processIncarnation) {
        return false
      }
      durableChatProviderSession(sessions, handle, sessionId)
      const exact = sessions.getExactWorkerProviderSession(handle, 0)
      const row = sessions
        .getAgentProviderSessionRows()
        .find((entry) => entry.paneKey === exact?.paneKey && entry.receivedAt === exact.observedAt)
      return !!(
        row?.observation?.origin === 'hook' &&
        row.observation.kind === 'transition' &&
        row.observation.observedAt >= submittedAt &&
        row.turnStartedAt !== undefined &&
        row.turnStartedAt >= submittedAt
      )
    } catch {
      return false
    }
  }
}

/** What one durable chat message adds to its prompt attempt: a session check, settled writes and a transcript mark. */
export class DurableChatPromptAttempt {
  private transcript: RuntimeTerminalPromptDelivery['chatTranscript']

  constructor(
    private readonly host: DurableChatPromptsHost,
    private readonly handle: string,
    private readonly ptyId: string,
    private readonly options: RuntimeAgentPromptWriteOptions,
    private readonly composer: ChatComposer
  ) {}

  /** `base`, which also refuses once the terminal runs another session than the chat shows. */
  guard(base: PromptWriteGuard): PromptWriteGuard {
    const assertWritable = (signal: AbortSignal): void => {
      base.assertWritable(signal)
      durableChatSubmissionSession(
        this.host.sessions,
        this.handle,
        this.composer.expectedSessionId,
        this.canSubmitRestored()
      )
    }
    return {
      assertWritable,
      beforeWrite: async (signal) => {
        assertWritable(signal)
        await base.beforeWrite(signal)
        assertWritable(signal)
      }
    }
  }

  /** An unconfirmed write may have landed, so it ends the attempt rather than being repeated. */
  async write(data: string): Promise<boolean> {
    const result = await this.host.writeSettled(this.ptyId, data, this.options.inputKind)
    if (result?.outcome !== 'accepted') {
      throw new Error('terminal_write_unconfirmed')
    }
    return true
  }

  /** Clears the composer and pastes the message's images, ahead of its text. */
  async prepareComposer(paste: {
    joinsPasteFrame: boolean
    signal: AbortSignal
    beforeWrite: () => Promise<void>
    assertPermission: () => void
  }): Promise<void> {
    const { host, ptyId, options } = this
    const agent = host.getPtyAgent(ptyId)
    if (!isCodexFamilyAgent(agent)) {
      throw new Error('terminal_handle_stale')
    }
    await writeDurableChatComposerPrefix({
      agent,
      composer: this.composer,
      text: options.promptForSchedule ?? '',
      write: async (data) => {
        await paste.beforeWrite()
        paste.assertPermission()
        host.assertInputAdmitted(ptyId, options.inputSource)
        await this.write(data)
      },
      confirmEmpty: async () => {
        const screen = await host.readWaitScreen(ptyId)
        await paste.beforeWrite()
        return !!screen && !screen.draft?.trim()
      },
      delay: (ms) => waitForAgentPromptDelay(ms, paste.signal)
    })
    await paste.beforeWrite()
    if (paste.joinsPasteFrame) {
      await this.markTranscript()
    }
  }

  /** Marks the transcript's end, then presses Enter: the reply is looked for after that mark. */
  async submit(bytes: string, beforeWrite: () => Promise<void>): Promise<boolean> {
    await this.markTranscript()
    await beforeWrite()
    return this.write(bytes)
  }

  attachTranscript(delivery: RuntimeTerminalPromptDelivery): void {
    if (this.transcript) {
      delivery.chatTranscript = this.transcript
    }
  }

  private async markTranscript(): Promise<void> {
    this.transcript = await captureDurableChatTranscriptBoundary(
      this.host.sessions,
      this.handle,
      this.composer.expectedSessionId,
      this.canSubmitRestored()
    )
  }

  private canSubmitRestored(): boolean {
    if (!this.composer.reconcileRestoredSession) {
      return false
    }
    const terminal = this.host.sessions.getOrchestrationDispatchAuthority(this.handle)
    return !!terminal && this.host.hasRestoredReceipt(terminal)
  }
}
