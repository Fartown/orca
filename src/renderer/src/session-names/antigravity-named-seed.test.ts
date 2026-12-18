import { expect, it } from 'vitest'
import type { AiVaultSession } from '../../../shared/ai-vault/contracts/ai-vault-types'
import { resolveSessionDisplayTitle } from '../../../shared/session-display-title'
import {
  projectSessionNameSlot,
  sessionNameSlotCandidates
} from '../../../shared/session-names/session-name-slot'
import { collectScannedSessionNameSeeds } from './scanned-session-name-seeds'

it('a host that cannot confirm the name still shows a scanned Antigravity native title', () => {
  const session: AiVaultSession = {
    id: 'row',
    executionHostId: 'ssh:host',
    agent: 'antigravity',
    sessionId: '1d000000-0000-4000-8000-00000000000d',
    title: 'Native title',
    titleKind: 'named',
    generatedTitle: '查一下这个问题',
    cwd: null,
    branch: null,
    model: null,
    filePath: '/home/ada/transcript_full.jsonl',
    codexHome: null,
    createdAt: null,
    updatedAt: null,
    modifiedAt: '2026-12-01T10:05:00.000Z',
    messageCount: 1,
    totalTokens: 0,
    previewMessages: [],
    queuedMessageCount: 0,
    subagentTranscriptCount: 0,
    resumeCommand: '',
    subagent: null
  }
  const [seed] = [...collectScannedSessionNameSeeds([session], new Map()).byHost.values()][0]!
  const slot = projectSessionNameSlot({
    agent: seed.agent,
    sessionId: seed.sessionId,
    title: seed,
    evidence: {
      agent: seed.agent,
      sessionId: seed.sessionId,
      providerName: { kind: 'unavailable' }
    },
    manualTitle: null
  })
  expect(resolveSessionDisplayTitle(sessionNameSlotCandidates(slot))?.title).toBe('Native title')
})
