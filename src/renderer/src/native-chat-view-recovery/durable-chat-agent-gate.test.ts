import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { createCompatibleRuntimeStatusResponse } from '@/runtime/rpc/testing/runtime-compatibility-test-fixture'
import { toRemoteRuntimePtyId } from '../../../shared/remote-runtime/remote-runtime-pty-id'
import { toAppSshPtyId } from '../../../shared/remote-runtime/ssh/ssh-pty-id'
import { DURABLE_CHAT_TRAE_COMPOSER_CAPABILITY } from '../../../shared/native-chat-view-recovery/durable-chat-submit'
import { durableChatServesAgent } from './durable-chat-agent-gate'

vi.mock('@/store', async () => {
  const { createTestStore } = await import('@/store/testing/app-store-test-fixture')
  return { useAppStore: createTestStore() }
})

const LOCAL = 'pty-local'
const LEGACY_SSH = toAppSshPtyId('conn-1', 'pty-1')
const NEW_HOST = toRemoteRuntimePtyId('term-1', 'env-new')
const OLD_HOST = toRemoteRuntimePtyId('term-1', 'env-old')
const UNSEEN_HOST = toRemoteRuntimePtyId('term-1', 'env-unseen')

beforeEach(() => {
  const status = createCompatibleRuntimeStatusResponse().result
  const capabilities = status.capabilities ?? []
  useAppStore.setState({
    runtimeStatusByEnvironmentId: new Map([
      [
        'env-new',
        {
          status: {
            ...status,
            capabilities: [...capabilities, DURABLE_CHAT_TRAE_COMPOSER_CAPABILITY]
          },
          checkedAt: 1
        }
      ],
      [
        'env-old',
        {
          status: {
            ...status,
            capabilities: capabilities.filter((c) => c !== DURABLE_CHAT_TRAE_COMPOSER_CAPABILITY)
          },
          checkedAt: 1
        }
      ]
    ])
  })
})

describe('durable chat agent gate', () => {
  it('keeps Codex on durable submit wherever it runs', () => {
    for (const ptyId of [LOCAL, LEGACY_SSH, NEW_HOST, OLD_HOST, UNSEEN_HOST]) {
      expect(durableChatServesAgent('codex', ptyId)).toBe(true)
    }
  })

  it('sends TRAE durably only where the host can take it', () => {
    expect(durableChatServesAgent('trae', LOCAL)).toBe(true)
    expect(durableChatServesAgent('trae', NEW_HOST)).toBe(true)
    expect(durableChatServesAgent('trae', OLD_HOST)).toBe(false)
    expect(durableChatServesAgent('trae', UNSEEN_HOST)).toBe(false)
    expect(durableChatServesAgent('trae', LEGACY_SSH)).toBe(false)
  })

  it('leaves agents outside the Codex family on plain send', () => {
    expect(durableChatServesAgent('claude', LOCAL)).toBe(false)
  })
})
