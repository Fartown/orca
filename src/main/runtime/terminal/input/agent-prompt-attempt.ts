import {
  AGENT_PROMPT_SUBMIT,
  agentPromptSubmitJoinsPasteFrame,
  getAgentPromptHeldSubmitBudgetMs
} from '#shared/agent-launch/startup/agent-prompt-injection'
import type { TerminalAgent } from '#shared/agent-status/identity/terminal-agent'
import type { DurableChatPromptAttempt } from '../../../native-chat-view-recovery/durable-chat-prompt-runtime'
import type { DueEdge } from './agent-prompt-due-edges'
import type { AgentPromptControls } from './agent-prompt-controls'
import type { AgentPromptPermissionGuards } from './agent-prompt-permission-guards'
import { type AgentPromptRenderGate, createAgentPromptRenderGate } from './agent-prompt-render-gate'
import { waitForAgentPromptPromise } from './agent-prompt-signals'
import type {
  AgentPromptActivity,
  AgentPromptWaitTextCache
} from './agent-prompt-submission-verification'
import { deliverPastedAgentPromptSubmit } from './agent-prompt-submit-delivery'
import type { RuntimeAgentPromptWriteOptions } from './agent-prompt-write-options'
import { resolvePtyWriteHostPlatform } from './pty-write-host-platform'
import { assertTerminalInputAdmitted } from './terminal-input-admission'
import type { TerminalInputDeps } from './terminal-input-contract'
import {
  prepareWindowsAntigravityPromptWrite,
  type ResolvedTerminalAgentPromptWrite
} from './windows-antigravity-prompt-file'

export type AgentPromptTarget = { handle: string; ptyId: string; generation: number }

export type AgentPromptAttemptSignals = {
  /** Until Enter is written: the caller's cancel or the process's end stops it. */
  deliverySignal: AbortSignal
  /** For later Enter retries: also ends when the caller stops watching. */
  admissionSignal: AbortSignal
  /** For everything up to the paste: `admissionSignal`, or `deliverySignal` once a launch held it. */
  prePasteSignal: AbortSignal
  lifecycleSignal: AbortSignal
}

export type AgentPromptSubmission = Awaited<ReturnType<typeof deliverPastedAgentPromptSubmit>>

/** One prompt on its way into one terminal: its guards, its paste and its Enter. */
export class AgentPromptAttempt {
  /** OMP needs the paste and its Enter in one write. */
  readonly joinsPasteFrame: boolean
  readonly dueEdgeBeforeWrite: DueEdge | undefined
  /** Set only for a durable chat message, whose writes wait to be settled. */
  readonly durableChat: DurableChatPromptAttempt | null
  private readonly writeHostPlatform: NodeJS.Platform
  private readonly baselineBeforePaste: AgentPromptActivity | undefined
  private readonly guard: ReturnType<AgentPromptControls['writability']['createGuard']>
  private readonly waitTextCache: AgentPromptWaitTextCache = {}
  private preparedWrite: ResolvedTerminalAgentPromptWrite | null = null
  private renderGate: AgentPromptRenderGate | null = null
  private pastedAt = 0

  constructor(
    private readonly deps: TerminalInputDeps,
    private readonly controls: AgentPromptControls,
    readonly target: AgentPromptTarget,
    incarnationId: string | null | undefined,
    private readonly signals: AgentPromptAttemptSignals,
    private readonly permission: Awaited<ReturnType<AgentPromptPermissionGuards['create']>>,
    readonly options: RuntimeAgentPromptWriteOptions
  ) {
    const { handle, ptyId, generation } = target
    const pty = deps.records.ptysById.get(ptyId)
    this.writeHostPlatform = resolvePtyWriteHostPlatform(pty)
    // The program in front reads the bytes; what was launched stands in for it only during startup.
    this.joinsPasteFrame = agentPromptSubmitJoinsPasteFrame(
      pty?.foregroundAgent ?? pty?.launchAgent
    )
    this.dueEdgeBeforeWrite = controls.correlation.dueEdge(ptyId)
    this.baselineBeforePaste = this.joinsPasteFrame ? this.readActivity() : undefined
    this.durableChat = controls.durableChat.attempt(handle, ptyId, options)
    const guard = controls.writability.createGuard(
      handle,
      ptyId,
      generation,
      incarnationId,
      options
    )
    this.guard = this.durableChat?.guard(guard) ?? guard
  }

  /** What was written, which can differ from what was asked: a long prompt may become a file reference. */
  get write(): ResolvedTerminalAgentPromptWrite {
    if (!this.preparedWrite) {
      throw new Error('agent prompt write used before it was prepared')
    }
    return this.preparedWrite
  }

  readonly readActivity = (): AgentPromptActivity =>
    this.controls.readActivity(this.target.handle, this.target.ptyId, this.waitTextCache)

  readonly isEarlierPromptTurn = (from: AgentPromptActivity, to: AgentPromptActivity): boolean =>
    this.controls.correlation.isEarlierPromptTurn(this.target.ptyId, from, to)

  /** The process check before the paste. `submit` runs a second one before Enter. */
  checkProcessBeforePaste(): Promise<void> {
    return this.guard.beforeWrite(this.signals.prePasteSignal)
  }

  /** Throws when the agent asks for permission; a promise only when its screen must catch up first. */
  checkPermission(): Promise<void> | null {
    const { prePasteSignal } = this.signals
    this.guard.assertWritable(prePasteSignal)
    const catchUp = this.permission.checkSafe()
    return (
      catchUp?.then(() => {
        this.guard.assertWritable(prePasteSignal)
        this.permission.assertSafe()
      }) ?? null
    )
  }

  prepareWrite(pastePayload: string): Promise<ResolvedTerminalAgentPromptWrite> {
    const { promptForSchedule, inputKind } = this.options
    const { prePasteSignal } = this.signals
    return waitForAgentPromptPromise(
      prepareWindowsAntigravityPromptWrite({
        platform: this.writeHostPlatform,
        pty: this.deps.records.ptysById.get(this.target.ptyId),
        pastePayload,
        prompt: promptForSchedule,
        inputKind,
        signal: prePasteSignal
      }),
      prePasteSignal
    )
  }

  usePrepared(write: ResolvedTerminalAgentPromptWrite): void {
    this.preparedWrite = write
  }

  async paste(): Promise<void> {
    const { pastePayload, filePath } = this.write
    if (this.durableChat) {
      await this.prepareChatComposer(this.durableChat)
    }
    this.armRenderGate()
    this.assertInputAdmitted()
    // Stamped before the write, so keys typed while it settles still count as after the paste.
    const writeStartedAt = Date.now()
    const bytes = this.joinsPasteFrame ? pastePayload + AGENT_PROMPT_SUBMIT : pastePayload
    if (!(await this.send(bytes))) {
      throw new Error('terminal_not_writable')
    }
    this.pastedAt = writeStartedAt
    this.controls.promptFiles.track(this.target.ptyId, filePath)
  }

  /** The paste already carried its Enter. */
  settleJoinedSubmit(): AgentPromptSubmission {
    this.options.onSubmitWritten?.()
    this.guard.assertWritable(this.signals.deliverySignal)
    return {
      baseline: this.baselineBeforePaste ?? this.readActivity(),
      pastedAt: this.pastedAt,
      pasteWrites: 1,
      enteredAt: this.pastedAt,
      renderWait: undefined,
      withheldFor: null
    }
  }

  submit(): Promise<AgentPromptSubmission> {
    const { controls, options, permission, write } = this
    const { handle, ptyId } = this.target
    const { deliverySignal } = this.signals
    return deliverPastedAgentPromptSubmit({
      initialPastedAt: this.pastedAt,
      renderGate: this.renderGate,
      composerReady: options.composerReady,
      pasteIngestMs: write.pasteIngestMs,
      pasteByteLength: write.pasteByteLength,
      prompt: write.prompt,
      writeHostPlatform: this.writeHostPlatform,
      signal: deliverySignal,
      suffixFailureError: options.suffixFailureError,
      readAgent: () => this.deps.agents.getPtyAgent(ptyId),
      guardSubmit: (pastedAt) =>
        controls.submitHolds.guardSubmit(
          handle,
          ptyId,
          { ...options, promptForSchedule: write.prompt },
          {
            permissionBaseline: permission.baseline,
            pastedAt,
            signal: deliverySignal,
            beforeWrite: () => this.checkProcessBeforeEnter()
          }
        ),
      assertWritable: () => this.guard.assertWritable(deliverySignal),
      readActivity: this.readActivity,
      catchUpPermissionIfLagging: (current) =>
        permission.catchUpIfLagging(current, deliverySignal, this.waitTextCache),
      assertSubmitSafe: (current) => permission.assertSubmitSafe(current),
      classifyAntigravityComposer: (current, screen) =>
        controls.submitHolds.classifyAntigravityComposer(
          ptyId,
          options,
          permission.baseline,
          current,
          screen
        ),
      rearmRenderGate: () => this.armRenderGate(),
      writePaste: () => {
        this.assertInputAdmitted()
        return this.send(write.pastePayload)
      },
      writeSubmit: (bytes) =>
        this.durableChat?.submit(bytes, () => this.guard.beforeWrite(deliverySignal)) ??
        this.send(bytes),
      onSubmitWritten: options.onSubmitWritten
    })
  }

  /** Presses Enter again while the agent holds the prompt unsent; answers how often. */
  resubmitWhileHeld(baseline: AgentPromptActivity, agent: TerminalAgent | null): Promise<number> {
    const { options, write } = this
    const { admissionSignal } = this.signals
    return this.controls.heldRetries.resubmitForSend(
      this.target.ptyId,
      this.target.generation,
      {
        ...options,
        signal: admissionSignal,
        beforeWrite: () => this.guard.beforeWrite(admissionSignal)
      },
      {
        baseline,
        readActivity: this.readActivity,
        isEarlierPromptTurn: this.isEarlierPromptTurn,
        assertWritable: () => {
          this.guard.assertWritable(admissionSignal)
          options.assertContinuation?.()
        },
        prompt: write.prompt,
        heldBudgetMs: getAgentPromptHeldSubmitBudgetMs(
          this.writeHostPlatform,
          agent,
          write.pastePayload
        )
      }
    )
  }

  /** After a failure, deletes a prompt file no running agent was told to read. */
  discardUnreadPromptFile(): void {
    const filePath = this.preparedWrite?.filePath
    if (filePath && (this.pastedAt === 0 || this.signals.lifecycleSignal.aborted)) {
      void this.controls.promptFiles.discardFile(filePath)
    }
  }

  disposeRenderGate(): void {
    this.renderGate?.dispose()
  }

  private checkProcessBeforeEnter(): Promise<void> {
    const { suffixFailureError } = this.options
    return this.guard.beforeWrite(this.signals.deliverySignal).catch((error: unknown) => {
      throw suffixFailureError ? new Error(suffixFailureError) : error
    })
  }

  // Built from the prepared write, so it waits for the bytes the agent really gets.
  private armRenderGate(): AgentPromptRenderGate | null {
    const { agents, ptyHost, output, screens } = this.deps
    this.renderGate?.dispose()
    this.renderGate = this.options.composerReady
      ? null
      : createAgentPromptRenderGate(
          {
            getPtyAgent: (ptyId) => agents.getPtyAgent(ptyId),
            catchUpScreen: (ptyId) => screens.terminalScreens.readForWait(ptyId),
            readComposerTypedText: (ptyId) => screens.readCaughtUpComposerTypedText(ptyId),
            getTerminalSize: (ptyId) => ptyHost.getTerminalSize(ptyId),
            subscribeToTerminalData: (ptyId, listener) =>
              output.subscribeToTerminalData(ptyId, listener)
          },
          this.target.ptyId,
          this.write.pasteIngestMs,
          this.write.prompt
        )
    this.renderGate?.arm()
    return this.renderGate
  }

  private assertInputAdmitted(): void {
    assertTerminalInputAdmitted(this.deps.views, this.target.ptyId, this.options.inputSource)
  }

  private async prepareChatComposer(chat: DurableChatPromptAttempt): Promise<void> {
    const { handle, ptyId } = this.target
    const { deliverySignal, prePasteSignal } = this.signals
    await chat.prepareComposer({
      joinsPasteFrame: this.joinsPasteFrame,
      signal: deliverySignal,
      beforeWrite: () => this.guard.beforeWrite(deliverySignal),
      assertPermission: () =>
        this.permission.assertSubmitSafe(this.controls.readActivity(handle, ptyId))
    })
    await this.guard.beforeWrite(prePasteSignal)
    this.permission.assertSafe()
  }

  private send(bytes: string): boolean | Promise<boolean> {
    if (this.durableChat) {
      return this.durableChat.write(bytes)
    }
    const { ptyController } = this.deps.ptyHost
    return Boolean(ptyController?.write(this.target.ptyId, bytes, this.options.inputKind))
  }
}
