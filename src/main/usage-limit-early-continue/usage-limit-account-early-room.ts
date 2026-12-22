// The account holds' side of early room. Each step makes the holds' own relaunch-rule call first,
// unchanged, then early room's, so the holds file (at its line budget) keeps one call per step.
import { accountSwitchRoom } from '../native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-account-cache'
import { switchFreeIdentity } from '../native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-chain'
import { UsageLimitEarlyRoom } from './usage-limit-early-room'

type SwitchRoomArgs = Parameters<typeof accountSwitchRoom>
type RelaunchedCuts = SwitchRoomArgs[4]

export class UsageLimitAccountEarlyRoom {
  private readonly room = new UsageLimitEarlyRoom()

  constructor(private readonly relaunched: RelaunchedCuts) {}

  /** The relaunch rules ask first: a cut whose runtime relaunched is theirs to release. */
  ask(
    id: string,
    cut: SwitchRoomArgs[1] & { chain?: number },
    providers: SwitchRoomArgs[2],
    scopes: SwitchRoomArgs[3],
    now: number,
    demands?: SwitchRoomArgs[6]
  ): void {
    accountSwitchRoom(id, cut, providers, scopes, this.relaunched, now, demands)
    const relaunched = this.relaunched.at(id, switchFreeIdentity(cut)) !== undefined
    this.room.ask(id, cut, providers.get(id), scopes.get(id), now, relaunched)
  }

  roomAt(...args: Parameters<UsageLimitEarlyRoom['roomAt']>): number | undefined {
    return this.room.roomAt(...args)
  }

  retain(shown: ReadonlySet<string>): void {
    this.relaunched.retain(shown)
    this.room.retain(shown)
  }

  clear(): void {
    this.relaunched.clear()
    this.room.clear()
  }
}
