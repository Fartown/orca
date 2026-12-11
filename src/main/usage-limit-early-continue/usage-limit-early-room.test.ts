import { expect, it } from 'vitest'
import type { ProviderRateLimits } from '../../shared/agent-usage/rate-limits/rate-limit-types'
import type { LegacyAgentSessionAccountHome } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { UsageLimitAccountHolds } from '../native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-account-hold'

const HOME: LegacyAgentSessionAccountHome = { variable: 'CLAUDE_CONFIG_DIR', path: '/homes/one' }
const ENDED = 1_000_000
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
// The limit line named a reset five days out; the chat never changed account or restarted.
const CUT = { turnItemId: 'turn-1', turnEndedAt: ENDED, resetsAt: ENDED + 5 * DAY, fence: 3 }

function waiting(read: () => ProviderRateLimits | null) {
  const holds = new UsageLimitAccountHolds()
  const refreshes: number[] = []
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: attribution reads only these fields
  const host = {
    store: {
      getRecord: () => ({
        provider: 'claude',
        location: { wslDistro: null },
        launchedAccount: { fence: 3, accountHome: HOME },
        lease: { runtimeFence: 3 }
      })
    },
    launchAccountHome: async () => HOME,
    usageLimitAutoContinue: {
      accountUsage: async () => ({
        scope: HOME.path,
        account: {
          key: HOME.path,
          read,
          refresh: (notWithinMs?: number) => refreshes.push(notWithinMs ?? 0) > 0
        }
      })
    }
  } as unknown as Parameters<UsageLimitAccountHolds['attribute']>[1]
  const pass = async (now: number, chain = 0) => {
    holds.beginPass(now)
    await holds.attribute('chat', host, CUT, now)
    const cut = { ...holds.withSwitchReset('chat', CUT), chain }
    holds.askForRelaunchRoom('chat', cut, now)
    return {
      resetsAt: holds.verdict('chat', cut, now).resetsAt,
      ready: holds.ready('chat', cut, now)
    }
  }
  return { pass, refreshes }
}

const reading = (weeklyUsedPercent: number, updatedAt: number): ProviderRateLimits => ({
  provider: 'claude',
  session: null,
  weekly: {
    usedPercent: weeklyUsedPercent,
    resetsAt: CUT.resetsAt,
    windowMinutes: 7 * 24 * 60,
    resetDescription: null
  },
  updatedAt,
  error: null,
  status: 'ok'
})

it('asks for usage on an interval while the named reset is ahead, and waits when none shows room', async () => {
  let current: ProviderRateLimits | null = null
  const { pass, refreshes } = waiting(() => current)
  expect(await pass(ENDED + MINUTE)).toEqual({ resetsAt: CUT.resetsAt, ready: false })
  await pass(ENDED + 2 * MINUTE)
  expect(refreshes).toEqual([10 * MINUTE])
  current = reading(100, ENDED + 11 * MINUTE)
  expect(await pass(ENDED + 12 * MINUTE)).toEqual({ resetsAt: CUT.resetsAt, ready: false })
  expect(refreshes).toEqual([10 * MINUTE, 10 * MINUTE])
})

it('continues at the first reading after the cut that shows room', async () => {
  let current: ProviderRateLimits | null = reading(40, ENDED - 1)
  const { pass } = waiting(() => current)
  // Room read before the turn ended says nothing about the limit that ended it.
  expect(await pass(ENDED + MINUTE)).toEqual({ resetsAt: CUT.resetsAt, ready: false })
  current = reading(40, ENDED + 4 * MINUTE)
  expect(await pass(ENDED + 4 * MINUTE + 20_000)).toEqual({
    resetsAt: ENDED + 4 * MINUTE,
    ready: true
  })
})

it('leaves a continue that hit the limit again to the reset it named', async () => {
  const { pass, refreshes } = waiting(() => reading(40, ENDED + 4 * MINUTE))
  expect(await pass(ENDED + 5 * MINUTE, 1)).toEqual({ resetsAt: CUT.resetsAt, ready: false })
  expect(refreshes).toEqual([])
})
