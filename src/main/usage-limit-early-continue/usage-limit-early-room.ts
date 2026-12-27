// A usage-limit cut waits for the reset its limit line named. The account can have room again long
// before that (the limit was lifted or raised), so while a cut waits this asks for the account's
// usage on a fixed interval and lets a reading that shows room, taken after the cut, release it.
// Derived each pass from readings; nothing is saved, and a reading that cannot be had changes nothing.
import { rateLimitShowsRoom } from '../../shared/agent-usage/rate-limits/rate-limit-spent-windows'
import type { ProviderRateLimits } from '../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  NATIVE_CHAT_USAGE_LIMIT_MAX_OVERDUE_MS,
  type NativeChatUsageLimitCut
} from '../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import {
  switchFreeIdentity,
  type SwitchReset
} from '../native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-chain'
import type { UsageLimitAccountScope } from '../native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-account-types'

export const USAGE_LIMIT_EARLY_ROOM_READ_INTERVAL_MS = 10 * 60_000

type WaitingCut = {
  cut: string
  /** Only a chain's first cut: a continue that hit the limit again waits for the reset it named. */
  first: boolean
  /** The newest reading seen for this cut; an older one arriving later never speaks. */
  seenAt?: number
  /** The first room of the current unbroken run of room readings, and the account it read. */
  room?: { at: number; account: string }
}

type CutFields = Pick<NativeChatUsageLimitCut, 'turnItemId' | 'resetsAt'> & SwitchReset

export class UsageLimitEarlyRoom {
  private readonly waiting = new Map<string, WaitingCut>()
  private readonly identities = new Map<string, { of: CutFields; identity: string }>()
  private readonly reads = new Map<string, number>()

  /** `switchFreeIdentity`, encoded once per cut: every pass asks for it several times per chat. */
  identity(id: string, { turnItemId, resetsAt, resetFromSwitch }: CutFields): string {
    const known = this.identities.get(id)
    if (
      known?.of.turnItemId === turnItemId &&
      known.of.resetsAt === resetsAt &&
      known.of.resetFromSwitch === resetFromSwitch
    ) {
      return known.identity
    }
    const of = { turnItemId, resetsAt, resetFromSwitch }
    const identity = switchFreeIdentity(of)
    this.identities.set(id, { of, identity })
    return identity
  }

  /** Asks the shared rate-limit service for a reading, at most once per interval per account scope,
   *  while the cut's own reset is still ahead and no reading in hand already releases it. */
  ask(
    id: string,
    limited: NativeChatUsageLimitCut & SwitchReset & { chain?: number },
    provider: string | undefined,
    scope: UsageLimitAccountScope | undefined,
    now: number,
    relaunched = false
  ): void {
    // A cut whose runtime relaunched is the relaunch rules' to release.
    if (relaunched) {
      this.waiting.delete(id)
      return
    }
    const cut = this.identity(id, limited)
    // A cut read without its chain is never taken as a first one.
    const first = limited.chain === 0
    if (this.waiting.get(id)?.cut !== cut) {
      this.waiting.set(id, { cut, first })
    }
    for (const [asked, at] of this.reads) {
      if (at + USAGE_LIMIT_EARLY_ROOM_READ_INTERVAL_MS <= now) {
        this.reads.delete(asked)
      }
    }
    const resetsAt = limited.resetFromSwitch ? undefined : limited.resetsAt
    if (!first || !provider || !scope || resetsAt === undefined || resetsAt <= now) {
      return
    }
    const key = JSON.stringify([provider, scope.scope])
    if (
      (this.reads.get(key) ?? Number.NEGATIVE_INFINITY) + USAGE_LIMIT_EARLY_ROOM_READ_INTERVAL_MS >
      now
    ) {
      return
    }
    const reading = scope.account?.read()
    if (reading && this.roomAt(id, limited, scope.account?.key, reading, now) !== undefined) {
      return
    }
    const request = scope.account?.refresh ?? scope.bootstrap
    if (request?.(USAGE_LIMIT_EARLY_ROOM_READ_INTERVAL_MS)) {
      this.reads.set(key, now)
    }
  }

  /** Undefined until `ask` has seen this cut. When room released the cut: the first room of the current run of readings taken after the
   *  cut's turn ended, inside the overdue window. Undefined for no usable reading, an older one,
   *  spending, a reading the chat itself reported, or no windows to show room. */
  roomAt(
    id: string,
    limited: Pick<NativeChatUsageLimitCut, 'turnItemId' | 'resetsAt' | 'turnEndedAt'> &
      SwitchReset & { chain?: number },
    account: string | undefined,
    reading: ProviderRateLimits | null | undefined,
    now: number
  ): number | undefined {
    const waiting = this.waiting.get(id)
    const { turnEndedAt } = limited
    if (
      !waiting?.first ||
      waiting.cut !== this.identity(id, limited) ||
      // Queued mail and the published state ask with a later chain: neither may release early.
      (limited.chain ?? 0) > 0 ||
      account === undefined ||
      turnEndedAt === undefined ||
      reading?.status !== 'ok' ||
      reading.usageMetadata?.source === 'live-session' ||
      reading.updatedAt <= turnEndedAt ||
      reading.updatedAt < (waiting.seenAt ?? Number.NEGATIVE_INFINITY)
    ) {
      return undefined
    }
    waiting.seenAt = reading.updatedAt
    if (!rateLimitShowsRoom(reading)) {
      waiting.room = undefined
      return undefined
    }
    if (
      waiting.room?.account !== account ||
      reading.updatedAt - waiting.room.at > NATIVE_CHAT_USAGE_LIMIT_MAX_OVERDUE_MS
    ) {
      waiting.room = { at: reading.updatedAt, account }
    }
    return now - waiting.room.at <= NATIVE_CHAT_USAGE_LIMIT_MAX_OVERDUE_MS
      ? waiting.room.at
      : undefined
  }

  retain(shown: ReadonlySet<string>): void {
    for (const id of this.waiting.keys()) {
      if (!shown.has(id)) {
        this.waiting.delete(id)
      }
    }
    for (const id of this.identities.keys()) {
      if (!shown.has(id)) {
        this.identities.delete(id)
      }
    }
  }

  clear(): void {
    this.waiting.clear()
    this.identities.clear()
    this.reads.clear()
  }
}
