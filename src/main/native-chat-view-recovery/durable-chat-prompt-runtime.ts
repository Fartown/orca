import { OrcaRuntimeWithAgentPromptWriteGuards } from '../runtime/terminal/input/terminal-agent-prompt-guards'
import type { RuntimeAgentPromptWriteOptions } from '../runtime/terminal/input/agent-prompt-write-options'
import type { RuntimeTerminalPromptDelivery } from '../../shared/terminal/runtime/runtime-terminal-send-contract'
import type { AgentPromptActivity } from '../runtime/terminal/input/agent-prompt-submission-verification'
import { assertTerminalInputAdmitted } from '../runtime/terminal/input/terminal-input-admission'
import {
  agentPromptObservationSignal,
  assertAgentPromptRequestActive,
  waitForAgentPromptDelay
} from '../runtime/terminal/input/agent-prompt-signals'
import {
  captureDurableChatTranscriptBoundary,
  durableChatProviderSession,
  durableChatSubmissionSession
} from './durable-chat-transcript-boundary'
import { restoredTerminalAuthorityMatches } from './restored-terminal-authority'
import { writeDurableChatComposerPrefix } from './durable-chat-composer-input'
import { durableChatSend } from './durable-chat-send-options'
import { isCodexFamilyAgent } from '../../shared/trae-agent/codex-family'

export abstract class OrcaRuntimeWithDurableChatPrompt extends OrcaRuntimeWithAgentPromptWriteGuards {
  /** terminal.send branches on the returned `usesAgentPrompt`, so its durable chat check costs that method no import or statement. */
  vetDurableChatSend(
    params: { chatComposer?: RuntimeAgentPromptWriteOptions['chatComposer'] },
    requestReceipt: unknown,
    usesAgentPrompt: boolean
  ): boolean {
    durableChatSend.assert(params.chatComposer, !!requestReceipt, usesAgentPrompt)
    return usesAgentPrompt
  }
  durableChatPromptOptions(chatComposer: RuntimeAgentPromptWriteOptions['chatComposer']) {
    return durableChatSend.promptOptions(chatComposer)
  }
  protected attachDurableChatTranscript(
    delivery: RuntimeTerminalPromptDelivery,
    chatTranscript: RuntimeTerminalPromptDelivery['chatTranscript']
  ): void {
    if (chatTranscript) {
      delivery.chatTranscript = chatTranscript
    }
  }
  protected agentPromptWriteGuards(
    handle: string,
    ptyId: string,
    generation: number,
    options: RuntimeAgentPromptWriteOptions
  ) {
    const write = (data: string) => this.writeAgentPromptChunk(ptyId, data, options)
    const observationSignal = agentPromptObservationSignal(options)
    assertAgentPromptRequestActive(observationSignal)
    this.assertAgentPromptGeneration(ptyId, generation)
    const lifecycleSignal = this.getPtyLifecycleSignal(ptyId)
    const deliverySignal = options.signal
      ? AbortSignal.any([options.signal, lifecycleSignal])
      : lifecycleSignal
    const admissionSignal = observationSignal
      ? AbortSignal.any([observationSignal, deliverySignal])
      : deliverySignal
    const incarnationId = this.ptysById.get(ptyId)?.incarnationId
    const guard = this.createAgentPromptWritabilityGuard(
      handle,
      ptyId,
      generation,
      incarnationId,
      options
    )
    const assertWritable = (signal: AbortSignal): void => {
      guard.assertWritable(signal)
      this.assertDurableChatSession(handle, options)
    }
    const beforeWrite = async (signal: AbortSignal): Promise<void> => {
      assertWritable(signal)
      await guard.beforeWrite(signal)
      assertWritable(signal)
    }
    return {
      write,
      assertWritable,
      beforeWrite,
      observationSignal,
      admissionSignal,
      deliverySignal,
      lifecycleSignal
    }
  }

  private assertDurableChatSession(handle: string, options: RuntimeAgentPromptWriteOptions): void {
    if (options.chatComposer) {
      durableChatSubmissionSession(
        this,
        handle,
        options.chatComposer.expectedSessionId,
        this.canSubmitRestoredChat(handle, options.chatComposer)
      )
    }
  }
  private canSubmitRestoredChat(
    handle: string,
    composer: NonNullable<RuntimeAgentPromptWriteOptions['chatComposer']>
  ): boolean {
    const terminal = this.getOrchestrationDispatchAuthority(handle)
    return !!(
      composer.reconcileRestoredSession &&
      terminal &&
      restoredTerminalAuthorityMatches(
        this.restoredOrchestrationAuthorityByPtyId.get(terminal.ptyId),
        terminal,
        (left, right) => this.orchestrationCompatibilityHostScopesEqual(left, right)
      )
    )
  }
  verifyRestoredChatProviderSession(
    handle: string,
    ptyId: string,
    processIncarnation: string,
    sessionId: string,
    submittedAt: number
  ): boolean {
    try {
      const binding = this.getTerminalPromptRequestBinding(handle)
      if (binding.ptyId !== ptyId || binding.processIncarnation !== processIncarnation) {
        return false
      }
      durableChatProviderSession(this, handle, sessionId)
      const exact = this.getExactWorkerProviderSession(handle, 0)
      const row = this.getAgentProviderSessionRows().find(
        (entry) => entry.paneKey === exact?.paneKey && entry.receivedAt === exact.observedAt
      )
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
  protected captureDurableChatBoundary(
    handle: string,
    composer: NonNullable<RuntimeAgentPromptWriteOptions['chatComposer']>
  ) {
    return captureDurableChatTranscriptBoundary(
      this,
      handle,
      composer.expectedSessionId,
      this.canSubmitRestoredChat(handle, composer)
    )
  }
  protected async writeAgentPromptChunk(
    ptyId: string,
    data: string,
    options: RuntimeAgentPromptWriteOptions
  ): Promise<boolean> {
    if (!options.chatComposer) {
      return this.ptyController?.write(ptyId, data, options.inputKind) ?? false
    }
    const result = await this.ptyController?.writeWithSettlement?.(ptyId, data, options.inputKind)
    if (result?.outcome !== 'accepted') {
      throw new Error('terminal_write_unconfirmed')
    }
    return true
  }
  protected async prepareDurableChatComposer(
    handle: string,
    ptyId: string,
    options: RuntimeAgentPromptWriteOptions,
    write: {
      permissionBaseline: AgentPromptActivity
      signal: AbortSignal
      beforeWrite: (signal: AbortSignal) => Promise<void>
    }
  ): Promise<void> {
    if (!options.chatComposer) {
      return
    }
    const { permissionBaseline, signal: deliverySignal, beforeWrite } = write
    const agent = this.getPtyAgent(ptyId)
    if (!isCodexFamilyAgent(agent)) {
      throw new Error('terminal_handle_stale')
    }
    await writeDurableChatComposerPrefix({
      agent,
      composer: options.chatComposer,
      text: options.promptForSchedule ?? '',
      write: async (data) => {
        await beforeWrite(deliverySignal)
        this.assertAgentPromptPermissionSafe(
          permissionBaseline,
          this.getAgentPromptActivity(handle, ptyId)
        )
        assertTerminalInputAdmitted(this, ptyId, options.inputSource)
        if (!(await this.writeAgentPromptChunk(ptyId, data, options))) {
          throw new Error('terminal_not_writable')
        }
      },
      confirmEmpty: async () => {
        const screen = await this.readCurrentTerminalWaitScreen(ptyId)
        await beforeWrite(deliverySignal)
        return !!screen && !screen.draft?.trim()
      },
      delay: (ms) => waitForAgentPromptDelay(ms, deliverySignal)
    })
    await beforeWrite(deliverySignal)
  }
}
