// @orca-isolated-worker -- The scanner entry owns the process IPC channel and tracing sink.
import { EventEmitter, once } from 'node:events'
import { beforeAll, expect, it, vi } from 'vitest'
import {
  AI_VAULT_SERVICE_PROTOCOL_VERSION,
  isAiVaultServiceChildMessage,
  type AiVaultServiceChildMessage,
  type AiVaultServiceParentMessage,
  type AiVaultServiceRequest
} from '../ai-vault/scan-service/session-scanner-service-protocol'

const scanAiVaultSessionsPaged = vi.hoisted(() => vi.fn())

vi.mock('../ai-vault/session-scanner', () => ({ scanAiVaultSessionsPaged }))
vi.mock('../ai-vault/parse-cache/session-parse-cache-persistence', () => ({
  flushSessionParseCachePersist: vi.fn(() => Promise.resolve()),
  initSessionParseCachePersistence: vi.fn()
}))

const SESSION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const replies = new EventEmitter()

function emit(message: AiVaultServiceParentMessage): void {
  const channel: EventEmitter = process
  channel.emit('message', message)
}

async function request(message: AiVaultServiceRequest): Promise<AiVaultServiceChildMessage> {
  const response = once(replies, String(message.id))
  emit(message)
  const [result] = await response
  return result
}

beforeAll(async () => {
  process.send = (message: unknown, handleOrCallback?: unknown) => {
    if (
      isAiVaultServiceChildMessage(message) &&
      (message.type === 'result' || message.type === 'error')
    ) {
      replies.emit(String(message.id), message)
    }
    if (typeof handleOrCallback === 'function') {
      handleOrCallback(null)
    }
    return true
  }
  await import('../ai-vault/scan-service/session-scanner-service-entry')
  emit({
    type: 'init',
    protocol: AI_VAULT_SERVICE_PROTOCOL_VERSION,
    sessionParseCache: null,
    sessionSearch: null
  })
})

it('keeps scanned native name evidence in the service title cache', async () => {
  const providerName = { kind: 'named', title: 'Native name', field: 'custom-title' }
  scanAiVaultSessionsPaged.mockResolvedValue({
    result: {
      sessions: [
        {
          agent: 'claude',
          sessionId: SESSION_ID,
          title: 'Prompt fallback',
          providerName,
          generatedTitle: 'Generated'
        }
      ],
      issues: [],
      scannedAt: '2026-10-05'
    }
  })
  const scan = await request({ type: 'request', id: 1, operation: 'scan', options: {} })
  expect(scan).toMatchObject({ type: 'result', operation: 'scan' })
  const result = await request({
    type: 'request',
    id: 2,
    operation: 'titles',
    requests: [{ agent: 'claude', sessionId: SESSION_ID }]
  })
  expect(result).toMatchObject({
    type: 'result',
    value: {
      titles: [
        {
          agent: 'claude',
          sessionId: SESSION_ID,
          title: 'Prompt fallback',
          providerName,
          generatedTitle: 'Generated'
        }
      ]
    }
  })
})
