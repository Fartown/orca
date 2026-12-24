import { hostHtmlBoxDatabases } from './html-box-database-host'
import { browserDatabases, type HtmlBoxDatabases } from './html-box-databases'
import {
  htmlBoxHostMessage,
  readHtmlBoxGuestMessage,
  type HtmlBoxGuestMessage,
  type HtmlBoxHostMessage,
  type HtmlBoxSnapshot,
  type HtmlBoxStorageChange
} from './html-box-messages'
import {
  changeHtmlBoxStorage,
  subscribeHtmlBoxStorage,
  type HtmlBoxStorageRefusal
} from './html-box-storage'

const SNAPSHOT_TIMEOUT_MS = 10_000
/** As long as the chat's visuals wait: a page busy starting up must not be taken for one that left. */
const ANSWER_TIMEOUT_MS = 5_000

export type HtmlBoxConnection = {
  post: (message: HtmlBoxHostMessage) => void
  /** Called for each `load` of the frame; reports the page as gone when nothing of ours answers. */
  loaded: () => void
  snapshot: (css: string, fresh: boolean) => Promise<HtmlBoxSnapshot | null>
  close: () => void
}

export type HtmlBoxEvents = {
  onMessage: (message: HtmlBoxGuestMessage) => void
  /** The frame went to another address and the page is no longer in it. */
  onLeft: () => void
}

/** Where the storage and the databases of all pages are kept. */
export type HtmlBoxKeeping = {
  /**
   * Keeps what the page on channel `from` wrote and then tells the listeners, or answers with what
   * there was no room for. Changes are handed over in the order they were made.
   */
  change: (
    change: HtmlBoxStorageChange,
    from: string
  ) => HtmlBoxStorageRefusal | null | Promise<HtmlBoxStorageRefusal | null>
  subscribe: typeof subscribeHtmlBoxStorage
  /** Characters all pages may keep between them, on a device that may have room for fewer than usual. */
  room?: () => number
  databases: HtmlBoxDatabases
}

const IN_BROWSER: HtmlBoxKeeping = {
  change: changeHtmlBoxStorage,
  subscribe: subscribeHtmlBoxStorage,
  databases: browserDatabases
}

/** Speaks with the page on `channel`, wherever in `frame` it runs. */
export function connectHtmlBox(
  frame: HTMLIFrameElement,
  channel: string,
  events: HtmlBoxEvents,
  keeping: HtmlBoxKeeping = IN_BROWSER
): HtmlBoxConnection {
  let started = false
  let leaving: ReturnType<typeof setTimeout> | null = null
  let asked = 0
  const snapshots = new Map<number, (page: HtmlBoxSnapshot | null) => void>()

  const post = (message: HtmlBoxHostMessage): void =>
    frame.contentWindow?.postMessage(htmlBoxHostMessage(channel, message), '*')
  const stay = (): void => {
    if (leaving !== null) {
      clearTimeout(leaving)
      leaving = null
    }
  }
  const settle = (id: number, page: HtmlBoxSnapshot | null): void => {
    snapshots.get(id)?.(page)
    snapshots.delete(id)
  }
  const databases = hostHtmlBoxDatabases(post, keeping.databases)
  const onWindowMessage = (event: MessageEvent): void => {
    const message = readHtmlBoxGuestMessage(event.data, channel)
    if (!message) {
      return
    }
    if (message.kind === 'ready') {
      started = true
      stay()
      databases.letGo()
    } else if (message.kind === 'store') {
      const { key, value } = message
      void Promise.resolve(keeping.change({ key, value }, channel)).then((refused) => {
        if (refused) {
          post({ kind: 'store-refused', ...refused })
        }
      })
    } else if (message.kind === 'snapshot') {
      settle(message.id, message.page)
    } else {
      databases.receive(message)
    }
    events.onMessage(message)
  }
  window.addEventListener('message', onWindowMessage)
  const unsubscribe = keeping.subscribe((change, from) => {
    if (from !== channel) {
      post({ kind: 'stored', ...change })
    }
  })

  return {
    post,
    loaded() {
      stay()
      if (started) {
        // This load is the page that has already spoken; the next one must speak too.
        started = false
        return
      }
      post({ kind: 'ping' })
      leaving = setTimeout(events.onLeft, ANSWER_TIMEOUT_MS)
    },
    snapshot(css, fresh) {
      const id = ++asked
      return new Promise((resolve) => {
        snapshots.set(id, resolve)
        setTimeout(settle, SNAPSHOT_TIMEOUT_MS, id, null)
        post({ kind: 'snapshot', id, css, fresh })
      })
    },
    close() {
      window.removeEventListener('message', onWindowMessage)
      databases.close()
      unsubscribe()
      stay()
      snapshots.forEach((resolve) => resolve(null))
    }
  }
}
