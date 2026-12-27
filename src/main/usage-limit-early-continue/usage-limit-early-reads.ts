import type { NativeChatUsageLimitCut } from '../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import type { SwitchReset } from '../native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-chain'
import type { UsageLimitAccountScope } from '../native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-account-types'

export const USAGE_LIMIT_EARLY_READ_INTERVAL_MS = 10 * 60_000

/**
 * Upstream continues a chat early once a usage reading shows its limit gone, but asks for no reading
 * while the reset the limit line named is ahead. This asks for one; what it releases is upstream's call.
 */
export class UsageLimitEarlyReads {
  private readonly askedAt = new Map<string, number>()

  ask(
    { resetsAt, resetFromSwitch }: Pick<NativeChatUsageLimitCut, 'resetsAt'> & SwitchReset,
    provider: string | undefined,
    scope: UsageLimitAccountScope | undefined,
    now: number,
    isRelaunched: () => boolean
  ): void {
    if (!provider || !scope || resetFromSwitch || resetsAt === undefined || resetsAt <= now) {
      return
    }
    const key = JSON.stringify([provider, scope.scope])
    const askedAt = this.askedAt.get(key) ?? Number.NEGATIVE_INFINITY
    // A cut whose runtime relaunched has reads of its own.
    if (askedAt + USAGE_LIMIT_EARLY_READ_INTERVAL_MS > now || isRelaunched()) {
      return
    }
    const request = scope.account?.refresh ?? scope.bootstrap
    if (request?.(USAGE_LIMIT_EARLY_READ_INTERVAL_MS)) {
      this.askedAt.set(key, now)
    }
  }

  clear(): void {
    this.askedAt.clear()
  }
}
