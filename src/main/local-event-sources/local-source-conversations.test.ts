// A local source's conversation keeps its running turn's state through everything that resets the
// cloud's: an Orca account reset, a restart that cut the turn, and a new chat host. Each case here
// lost the turn's answer before the seam kept local sources apart.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
import { heldTurnEnds } from '../external-conversations/external-conversation-restart-cuts'
import { ExternalConversationSeam } from '../external-conversations/external-conversation-seam'
import { conversationPane } from '../external-conversations/external-conversation-types'

const SESSION_ID = 'run-chat-1'
const PANE_KEY = chatPaneKey(SESSION_ID)
const FOLDER_ID = 'bot-home-1'
const WORKTREE_ID = folderWorkspaceKey(FOLDER_ID)
const THREAD = { source: 'local' as const, externalId: 'tracker:repo-7:42' }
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
})
