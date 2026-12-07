import { describe, expect, it } from 'vitest'
// Why a value import: the Bun runner only moves SQLite tests to Node when they import this directly.
import { LocalTasksDatabase } from '../local-tasks-database'
import { runLocalTaskRecommendationAnalysis } from './local-task-recommendation-analysis'
import type { LocalTaskRecommendationPorts } from './local-task-recommendation-ports'
import {
  insertLocalTaskRecommendation,
  readLocalTaskRecommendation
} from './local-task-recommendation-store'

describe('a session recommendation analysis', () => {
  it('ends as a failure instead of staying analyzing when something it calls throws', async () => {
    const db = LocalTasksDatabase.openTransient()
    const session = {
      hostId: 'local',
      worktreeId: 'repo::/work/shop',
      surface: 'terminal' as const,
      paneKey: 'tab:leaf'
    }
    const row = db.transaction(() =>
      insertLocalTaskRecommendation(
        db,
        { session, state: 'analyzing', origin: 'manual', generation: 1 },
        1_000
      )
    )
    const fail = (): never => {
      throw new Error('host went away')
    }
    const throwing: LocalTaskRecommendationPorts = {
      subscribeHookStatus: fail,
      hookSessionsNow: fail,
      subscribePaneEnded: fail,
      paneSession: fail,
      chatEnded: fail,
      branch: fail,
      subscribeChatTurns: fail,
      subscribeChatRecords: fail,
      chat: fail,
      readTerminalConversation: fail,
      readChatConversation: fail,
      workspace: fail,
      readWork: fail,
      readRequirements: fail,
      isOrchestrationWorker: fail,
      generate: fail,
      cancelGeneration: fail
    }

    await runLocalTaskRecommendationAnalysis(
      {
        db,
        ports: throwing,
        now: () => 2_000,
        preference: () => null,
        recorded: () => undefined
      },
      { id: row.id, generation: row.generation, session, linked: false },
      new AbortController().signal
    )

    expect(readLocalTaskRecommendation(db, row.id)).toMatchObject({
      state: 'entry',
      failure: { code: 'agent_failed' }
    })
    db.close()
  })
})
