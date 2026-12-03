import type { MentionHistoryCursor, MentionHistoryPage, MentionMessage } from './contracts'

function prependHistory(earlier: MentionMessage[], later: MentionMessage[]): MentionMessage[] {
  const first = later[0]
  const overlap = earlier.findIndex((row) => row.messageId === first?.messageId)
  if (overlap === -1) {
    return [...earlier, ...later]
  }
  const previous = earlier[overlap]
  const start = previous.bodyStart ?? 0
  const end = first.bodyStart ?? 0
  if (start < end) {
    const joined = {
      ...first,
      bodyStart: previous.bodyStart,
      body: previous.body.slice(0, end - start) + first.body
    }
    return [...earlier.slice(0, overlap), joined, ...later.slice(1)]
  }
  return [...earlier.slice(0, overlap), ...later]
}

type Snapshot = {
  messages: MentionMessage[]
  nextBefore: MentionHistoryCursor | null
  loadingEarlier: boolean
  failed: boolean
}

export function createMentionHistoryPager(
  read: (before?: MentionHistoryCursor) => Promise<MentionHistoryPage>
) {
  let state: Snapshot = { messages: [], nextBefore: null, loadingEarlier: false, failed: false }
  let loadedEarlier = false
  let revision = 0
  const listeners = new Set<() => void>()
  function publish(next: Snapshot) {
    state = next
    for (const listener of listeners) {
      listener()
    }
  }
  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async refresh() {
      const version = ++revision
      try {
        const page = await read()
        if (version !== revision) {
          return
        }
        const overlaps =
          loadedEarlier &&
          page.nextBefore &&
          state.messages.some((row) => row.messageId === page.messages[0]?.messageId)
        if (!overlaps) {
          loadedEarlier = false
        }
        publish({
          messages: overlaps ? prependHistory(state.messages, page.messages) : page.messages,
          nextBefore: overlaps ? state.nextBefore : page.nextBefore,
          loadingEarlier: state.loadingEarlier,
          failed: false
        })
      } catch {
        if (version === revision) {
          publish({ ...state, failed: true })
        }
      }
    },
    async loadEarlier() {
      const cursor = state.nextBefore
      if (!cursor || state.loadingEarlier) {
        return
      }
      publish({ ...state, loadingEarlier: true })
      try {
        const page = await read(cursor)
        if (state.nextBefore === cursor) {
          loadedEarlier = true
          publish({
            messages: prependHistory(page.messages, state.messages),
            nextBefore: page.nextBefore,
            loadingEarlier: false,
            failed: false
          })
        } else {
          publish({ ...state, loadingEarlier: false })
        }
      } catch {
        publish({ ...state, loadingEarlier: false, failed: true })
      }
    }
  }
}
