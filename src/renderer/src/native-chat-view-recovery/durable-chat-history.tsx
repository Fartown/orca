import { useMemo } from 'react'
import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'
import {
  pendingSendsAsMessages,
  type NativeChatPendingSend
} from '../../../shared/native-chat/transcript/pending-sends/native-chat-pending-sends'
import {
  MessageRow,
  type MessageRowProps,
  type NativeChatDeliveryNotice
} from '../components/native-chat/messages/rows/NativeChatMessageRow'

const scrollToTop = (el: HTMLElement) => el.scrollIntoView({ block: 'start' })

/** Old delivery notices belong beside their host transcript anchor, outside the active turn. */
export function useDurableChatHistory(
  session: { messages: NativeChatMessage[]; hasMore: boolean; returnToLive?: () => void },
  pending: NativeChatPendingSend[],
  notices: ReadonlyMap<string, NativeChatDeliveryNotice>,
  runtimeContext: MessageRowProps['runtimeContext']
) {
  const { messages, hasMore, returnToLive } = session
  return useMemo(() => {
    const tail: NativeChatMessage[] = []
    const timedRows: { key: string; at: number; node: React.ReactNode }[] = []
    if (!pending.length) {
      return { tail, timedRows }
    }
    const dates = new Map<string, number>()
    let first = Infinity
    let last = -Infinity
    let lastId: string | undefined
    for (const row of messages) {
      if (row.source !== 'transcript' || row.timestamp === null) {
        continue
      }
      dates.set(row.id, row.timestamp)
      first = Math.min(first, row.timestamp)
      last = Math.max(last, row.timestamp)
      lastId = row.id
    }
    for (const entry of pending) {
      const message = pendingSendsAsMessages([entry])[0]
      if (!message) {
        continue
      }
      const notice = notices.get(message.id)
      const anchor = entry.afterMessageId ? dates.get(entry.afterMessageId) : undefined
      const at = anchor ?? entry.afterMessageTimestamp
      if (returnToLive && lastId && typeof at === 'number' && at > last) {
        continue
      }
      const historical =
        anchor !== undefined ? entry.afterMessageId !== lastId : typeof at === 'number' && at < last
      if (notice?.text && historical && typeof at === 'number') {
        timedRows.push({
          key: message.id,
          at: hasMore ? at : Math.max(first, at),
          node: (
            <MessageRow
              message={message}
              expandSignal={false}
              deliveryNotice={notice}
              runtimeContext={runtimeContext}
              onScrollMessageToTop={scrollToTop}
            />
          )
        })
      } else {
        tail.push(message)
      }
    }
    return { tail, timedRows }
  }, [messages, pending, notices, hasMore, returnToLive, runtimeContext])
}
