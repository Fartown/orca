// A local source's conversation keeps its running turn's state through everything that resets the
// cloud's: an Orca account reset, a restart that cut the turn, and a new chat host. Each case here
// lost the turn's answer before the seam kept local sources apart.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Automation } from '../../shared/automations/automation-definition'
import type { AutomationRun } from '../../shared/automations/history/automation-run'
import {
  createBotAutomationDispatcher,
  type BotAutomationSessions
} from '../automations/bot-automation-launch'
import { createAutomationLaunchGate } from '../automations/launch/automation-launch-gate'
import { makeTestBot } from '../bots/bot.test-fixture'
import { localRunEvent } from './local-event-checker'
import type { AgentPaneChange } from '../agent-hooks/observations/agent-transition-detector'
import type { AgentStatusIpcPayload } from '../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionExecutionLocation } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { ExternalConversationLink } from '../../shared/connectors/external-conversation-link'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import {
  chatPaneKey,
  type ConversationChat
} from '../external-conversations/external-conversation-chat'
import { DeliveryReceipts } from '../external-conversations/external-conversation-delivery-receipts'
import type {
  ConversationEvent,
  ConversationSnapshot
} from '../external-conversations/external-conversation-events'
import type { ExternalConversationHost } from '../external-conversations/external-conversation-host'
import type { ExternalConversationLinkStore } from '../external-conversations/external-conversation-link-index'
import {
  heldTurnEnds,
  restartCutTurnEnds
} from '../external-conversations/external-conversation-restart-cuts'
import { captureAutomationRunMessage } from '../automations/automation-run-message-capture'
import { botMessageBody } from '../bots/bot-run-message-body'
import { ExternalConversationSeam } from '../external-conversations/external-conversation-seam'
import { conversationPane } from '../external-conversations/external-conversation-types'

const SESSION_ID = 'run-chat-1'
const PANE_KEY = chatPaneKey(SESSION_ID)
const FOLDER_ID = 'bot-home-1'
const WORKTREE_ID = folderWorkspaceKey(FOLDER_ID)
const THREAD = { source: 'local' as const, externalId: 'tracker:bot-1:repo-7:42' }
const CHAT = {
  worktreeId: WORKTREE_ID,
  sessionId: SESSION_ID,
  agent: 'claude' as const,
  bot: { kind: 'bot' as const, botId: 'bot-1' }
}
const CURSOR = { epoch: 'e1', sequence: 20 }
const SCOPE: AgentSessionExecutionLocation = {
  executionHostId: LOCAL_EXECUTION_HOST_ID,
  wslDistro: null,
  workspaceId: WORKTREE_ID,
  workspaceKind: 'folder'
}

type Subscriber = Parameters<ConversationChat['subscribeTurnCompletions']>[0]
type Heard = ConversationEvent | ConversationSnapshot

function opener(): AgentJournalRenderItem {
  return {
    itemId: 'ask-1',
    revision: 1,
    sequence: 1,
    observedAt: 1,
    body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'look at this' }] }
  }
}

function statusRow(state: 'working' | 'blocked', stateStartedAt: number): AgentStatusIpcPayload {
  return {
    paneKey: PANE_KEY,
    state,
    prompt: '',
    connectionId: null,
    receivedAt: stateStartedAt,
    stateStartedAt,
    structuredHost: 'owned'
  }
}

function createHarness() {
  const db = new OrchestrationDb(':memory:')
  let folder: { id: string; externalConversations?: ExternalConversationLink[] } = { id: FOLDER_ID }
  const store: ExternalConversationLinkStore = {
    getWorktreeMeta: () => undefined,
    setWorktreeMeta: () => {},
    getRepos: () => [],
    getAllWorktreeMeta: () => ({}),
    getFolderWorkspaces: () => [folder],
    getFolderWorkspace: (id) => (id === FOLDER_ID ? folder : undefined),
    updateFolderWorkspace: (id, patch) => {
      if (id === FOLDER_ID) {
        folder = { ...folder, ...patch }
      }
    }
  }
  let row: AgentStatusIpcPayload | null = null
  let journal: AgentJournalRenderItem[] = []
  let readDone: (() => void) | null = null
  const paneListeners = new Set<(change: AgentPaneChange) => void>()
  const hostListeners = new Set<() => void>()

  const makeChat = () => {
    const subscribers = new Set<Subscriber>()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: implements only what the seam reads of a chat host.
    const chat = {
      deps: { store: { getConversation: () => ({ currentFence: 1 }) } },
      send: async (_caller: unknown, input: { beforeRun?: () => void }) => {
        input.beforeRun?.()
        return { ok: true as const, value: {} }
      },
      conversation: async () => ({ journal: { queuedMessages: { returned: async () => [] } } }),
      publishedWork: (sessionId: string) =>
        sessionId === SESSION_ID
          ? { working: row?.state === 'working', activeTurnOpener: opener(), actionablePrompts: [] }
          : undefined,
      subscribeTurnCompletions: (subscriber: Subscriber) => {
        subscribers.add(subscriber)
        return () => subscribers.delete(subscriber)
      },
      journalReads: async () => ({
        operationWindow: async () => {
          readDone?.()
          return { snapshot: { items: journal, submissions: [], cursor: CURSOR } }
        },
        canonicalItemIds: async (ids: readonly string[]) =>
          ids.map((itemId) => ({ itemId, canonicalItemId: itemId })),
        turnAttribution: async () => {
          readDone?.()
          return {
            cursor: CURSOR,
            turnItemId: 'turn-row',
            opener: opener(),
            stamps: [],
            messages: [opener()]
          }
        }
      })
    } as unknown as ConversationChat
    return { chat, subscribers }
  }
  let live = makeChat()
  const host: ExternalConversationHost = {
    chat: {
      current: () => live.chat,
      ensure: async () => live.chat,
      onChanged: (listener) => {
        hostListeners.add(listener)
        return () => hostListeners.delete(listener)
      }
    },
    bots: { refusal: () => null, open: async () => CHAT, workLinks: async () => [] }
  }
  const seam = new ExternalConversationSeam({
    store,
    receipts: new DeliveryReceipts(() => db),
    onWorkspaceRemoved: () => () => {},
    readHookRow: (paneKey) => (paneKey === PANE_KEY ? row : null),
    onAgentPaneChange: (listener) => {
      paneListeners.add(listener)
      return () => paneListeners.delete(listener)
    }
  })
  const heardBy = (watch: (listener: (event: Heard) => void) => () => void) => {
    const events: ConversationEvent[] = []
    watch((event) => {
      if (event.kind !== 'snapshot') {
        events.push(event)
      }
    })
    return events
  }
  return {
    seam,
    host,
    store,
    local: () => heardBy((listener) => seam.local.watch(host, listener)),
    cloud: () => heardBy((listener) => seam.watch(host, listener)),
    subscriberIds: () => [...live.subscribers].map(({ id }) => id),
    setRow: (next: AgentStatusIpcPayload) => {
      row = next
      for (const listener of paneListeners) {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only paneKey is read of a pane change.
        listener({ paneKey: PANE_KEY } as AgentPaneChange)
      }
    },
    /** A reinstalled chat host: a new object with no subscriber until the seam follows it. */
    replaceChatHost: () => {
      live = makeChat()
      hostListeners.forEach((listener) => listener())
    },
    endTurn: async (assistantText: string, at: number) => {
      journal = [
        opener(),
        {
          itemId: 'turn-row-1',
          revision: 1,
          sequence: 10,
          observedAt: 10,
          body: {
            kind: 'turn',
            turnId: 'turn-1',
            startedAt: at - 100,
            userItemId: 'ask-1',
            state: 'completed',
            outcome: 'success'
          }
        },
        {
          itemId: 'assistant-1',
          revision: 1,
          sequence: 15,
          observedAt: 15,
          body: {
            kind: 'message',
            role: 'assistant',
            blocks: [{ type: 'text', text: assistantText }]
          }
        }
      ]
      let read = false
      readDone = () => {
        read = true
      }
      for (const { emit } of live.subscribers) {
        emit({
          type: 'completion',
          completion: {
            scope: SCOPE,
            sessionId: SESSION_ID,
            turnId: 'turn-1',
            outcome: 'success',
            completedAt: at,
            journalCursor: CURSOR
          }
        })
      }
      await expect.poll(() => read).toBe(true)
      await new Promise((resolve) => setImmediate(resolve))
    },
    cleanup: () => {
      seam.dispose('connectors_disabled')
      db.close()
    }
  }
}

const turnEnds = (events: readonly ConversationEvent[]) =>
  events.filter((event) => event.kind === 'turn-ended')

let harness: ReturnType<typeof createHarness> | null = null
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(1_800_000_000_000)
})
afterEach(() => {
  harness?.cleanup()
  harness = null
  vi.useRealTimers()
})

describe("a local source's conversation", () => {
  it('answers an automation run bound to its thread after an Orca account reset', async () => {
    const rig = (harness = createHarness())
    const local = rig.local()
    const cloud = rig.cloud()
    // The run's chat already took its prompt; the run then binds its event's thread to that chat.
    rig.setRow(statusRow('working', 1_000))
    expect(rig.seam.adoptRun(THREAD, CHAT, 'look at this')).toBe(true)
    expect(local).toContainEqual(expect.objectContaining({ kind: 'turn-started', at: 1_000 }))

    // Signing in, out or switching account resets the cloud's side while the run still works.
    rig.seam.resetAccount()
    expect(rig.seam.replyTarget(PANE_KEY)).toMatchObject({ key: THREAD, turnId: 1_000 })

    await rig.endTurn('Done: two files changed.', 2_000)
    expect(turnEnds(local)).toEqual([
      expect.objectContaining({
        conversation: THREAD,
        turnId: 1_000,
        origin: 'delivery',
        lastAssistantMessage: 'Done: two files changed.'
      })
    ])
    expect(cloud).toEqual([])
  })

  it('hears a turn a restart cut, which the cloud watch never takes', () => {
    const rig = (harness = createHarness())
    expect(rig.seam.adoptRun(THREAD, CHAT, 'look at this')).toBe(true)
    const link = rig.store.getFolderWorkspace?.(FOLDER_ID)?.externalConversations?.[0]
    expect(link).toBeDefined()
    const cut = {
      kind: 'turn-ended' as const,
      ...conversationPane(link!, WORKTREE_ID),
      turnId: 500,
      stopReason: 'interruption' as const,
      at: 600
    }
    const held = heldTurnEnds(() => rig.seam)
    // Told at startup, before anything watches.
    held.tell(cut)
    // The cloud's watch begins first (its `watched` flushes what was held): not its conversation.
    const cloud = rig.cloud()
    held.flush()
    expect(cloud).toEqual([])
    // Still held for the local watch, however late it begins.
    const local = rig.local()
    held.flush()
    expect(local).toEqual([cut])
    held.flush()
    expect(local).toEqual([cut])
  })

  it("ends the first turn of an event's run the restart cut, though only its opener names the event", async () => {
    const rig = (harness = createHarness())
    expect(rig.seam.adoptRun(THREAD, CHAT, 'look at this')).toBe(true)
    const link = rig.store.getFolderWorkspace?.(FOLDER_ID)?.externalConversations?.[0]
    const rule = { id: 'on-1', source: 'local' as const, event: 'event' as const }
    const event = localRunEvent(
      { rule: { ...rule, provider: 'tracker', kind: 'k' }, botId: 'bot-1' },
      'tracker',
      {
        key: 'c-1',
        kind: 'k',
        occurredAt: 1,
        thread: 'repo-7:42'
      }
    )
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the capture reads only these fields.
    const automation = {
      id: 'a-1',
      name: 'Answer',
      prompt: 'Answer it.',
      enabled: true,
      bot: { botId: 'bot-1', runsIn: 'new', resultsTo: 'thread' }
    } as Automation
    const run = { id: 'r-1', trigger: 'event' as const, scheduledFor: 1, event }
    const automationRun = captureAutomationRunMessage(automation, run, 'Answer it.\n\nhi', null)
    const ends = await restartCutTurnEnds({
      cutByLastRun: new Set([SESSION_ID]),
      linksFor: () => [{ workspace: { worktreeId: WORKTREE_ID, sshHostId: null }, link: link! }],
      open: async () => null,
      offeredCuts: async () => new Map(),
      cutOf: async () => ({ cause: 'quit', turnId: 'turn-1' }),
      openerOf: async () => ({
        ...opener(),
        body: botMessageBody('Answer it.\n\nhi', { automationRun })
      }),
      startedAt: 1_000,
      now: () => 2_000
    })
    expect(ends).toEqual([
      expect.objectContaining({ conversation: THREAD, stopReason: 'interruption' })
    ])
  })

  it('keeps a running turn across a new chat host and still answers it', async () => {
    const rig = (harness = createHarness())
    const local = rig.local()
    rig.setRow(statusRow('working', 1_000))
    expect(rig.seam.adoptRun(THREAD, CHAT, 'look at this')).toBe(true)
    // Waiting on an approval: the status row no longer says when the turn began, so only what the
    // watch was told still names the turn.
    rig.setRow(statusRow('blocked', 1_500))

    rig.replaceChatHost()
    // Followed under its own id, so it takes no held turn end from the cloud's subscription.
    expect(rig.subscriberIds()).toEqual(['external-conversations-local'])
    expect(rig.seam.replyTarget(PANE_KEY)).toMatchObject({ key: THREAD, turnId: 1_000 })

    await rig.endTurn('Finished after the host came back.', 2_000)
    expect(turnEnds(local)).toEqual([
      expect.objectContaining({
        turnId: 1_000,
        origin: 'delivery',
        lastAssistantMessage: 'Finished after the host came back.'
      })
    ])
  })

  it('sends a second event in a thread to the chat still working there, which keeps its answer', async () => {
    const rig = (harness = createHarness())
    const local = rig.local()
    const started: string[] = []
    const intoSession: string[] = []
    let nextChat = 1
    const send = (sessionId: string) => ({ sessionId, clientMessageId: 'm', fingerprint: 'f' })
    const sessions: BotAutomationSessions = {
      startConversation: async () => {
        const sessionId = `run-chat-${nextChat++}`
        started.push(sessionId)
        return send(sessionId)
      },
      sendToSession: async (_bot, sessionId) => {
        intoSession.push(sessionId)
        return send(sessionId)
      },
      sendToBotChat: async () => send('unused'),
      sendToChat: async () => send('unused'),
      release: async () => {},
      homeOf: () => 'owner'
    }
    const dispatch = createBotAutomationDispatcher(
      sessions,
      {
        watch: async () => ({ next: () => new Promise(() => {}), dispose: () => {} }),
        deliver: async () => ({ status: 'completed', outputSnapshot: null }),
        couldNotStart: () => {}
      },
      {
        adopt: (conversation, chat, text) => rig.seam.adoptRun(conversation, chat, text),
        ownerChat: (conversation) => rig.seam.goneChats.linkedChatOf(rig.host, conversation)
      }
    )
    const bot = makeTestBot({ agent: 'claude' })
    const other = makeTestBot({ id: 'bot-2', name: 'Other', agent: 'claude' })
    const rule = {
      id: 'on-1',
      source: 'local' as const,
      event: 'event' as const,
      provider: 'tracker',
      kind: 'mentioned'
    }
    const runFor = async (key: string, as = bot) => {
      const target = { botId: as.id, runsIn: 'new' as const, resultsTo: 'thread' as const }
      const event = localRunEvent({ rule, botId: as.id }, 'tracker', {
        key,
        kind: 'mentioned',
        occurredAt: 1,
        thread: 'repo-7:42'
      })
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the dispatcher reads only these fields.
      const automation = {
        id: 'a-1',
        name: 'Answer',
        prompt: 'Answer it.',
        enabled: true,
        bot: target
      } as Automation
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the dispatcher reads only these fields.
      const run = {
        id: `r-${key}`,
        trigger: 'event',
        title: 'look at this',
        event
      } as AutomationRun
      const gate = createAutomationLaunchGate(() => true)
      await dispatch({
        automation,
        run,
        target: { ok: true, cwd: '/', bot: as, workspaceId: WORKTREE_ID, runsIn: 'new' },
        gate
      })
      // The run takes the launch, which is when a new chat binds its event's thread.
      void gate.accepted()?.completion
    }

    await runFor('comment-1')
    rig.setRow(statusRow('working', 1_000))
    expect(started).toEqual([SESSION_ID])
    expect(rig.seam.replyTarget(PANE_KEY)).toMatchObject({ key: THREAD, turnId: 1_000 })

    // Mentioned again in the same thread while the first run still works.
    await runFor('comment-2')
    expect(started).toEqual([SESSION_ID])
    expect(intoSession).toEqual([SESSION_ID])
    expect(rig.seam.replyTarget(PANE_KEY)).toMatchObject({ key: THREAD, turnId: 1_000 })

    // Another bot's event in the same thread is that bot's own conversation: it never goes into
    // the first bot's chat, and never takes the first bot's thread from it.
    await runFor('comment-3', other)
    expect(started).toEqual([SESSION_ID, 'run-chat-2'])
    expect(intoSession).toEqual([SESSION_ID])
    expect(rig.seam.replyTarget(PANE_KEY)).toMatchObject({ key: THREAD, turnId: 1_000 })
    expect(rig.seam.linkForSession('run-chat-2')).toMatchObject({
      externalId: 'tracker:bot-2:repo-7:42'
    })

    await rig.endTurn('Answer to the first mention.', 2_000)
    expect(turnEnds(local)).toEqual([
      expect.objectContaining({
        turnId: 1_000,
        lastAssistantMessage: 'Answer to the first mention.'
      })
    ])
  })
})
