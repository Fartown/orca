import {
  listHtmlBoxDatabases,
  readHtmlBoxDatabase,
  readHtmlBoxDatabaseChange,
  removeHtmlBoxDatabase,
  saveHtmlBoxDatabase,
  type HtmlBoxDatabaseChange
} from './html-box-databases'
import {
  htmlBoxHostMessage,
  readHtmlBoxGuestMessage,
  type HtmlBoxGuestMessage,
  type HtmlBoxHostMessage,
  type HtmlBoxSnapshot
} from './html-box-messages'
import { changeHtmlBoxStorage, subscribeHtmlBoxStorage } from './html-box-storage'

const SNAPSHOT_TIMEOUT_MS = 5_000
/** As long as the chat's visuals wait: a page busy starting up must not be taken for one that left. */
const ANSWER_TIMEOUT_MS = 5_000

export type HtmlBoxConnection = {
  post: (message: HtmlBoxHostMessage) => void
  /** Called for each `load` of the frame; reports the page as gone when nothing of ours answers. */
  loaded: () => void
  snapshot: (css: string) => Promise<HtmlBoxSnapshot | null>
  close: () => void
}

export type HtmlBoxEvents = {
  onMessage: (message: HtmlBoxGuestMessage) => void
  /** The frame went to another address and the page is no longer in it. */
  onLeft: () => void
}

type DatabaseListener = (change: HtmlBoxDatabaseChange, from: string) => void
const databaseListeners = new Set<DatabaseListener>()

/** Speaks with the page on `channel`, wherever in `frame` it runs. */
export function connectHtmlBox(
  frame: HTMLIFrameElement,
  channel: string,
  events: HtmlBoxEvents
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
  /** The databases this page holds a copy of. */
  const databases = new Set<string>()
  const readDatabase = async (id: number, name: string | null): Promise<void> => {
    if (name !== null) {
      databases.add(name)
    }
    const kept = name === null ? listHtmlBoxDatabases() : readHtmlBoxDatabase(name)
    post({ kind: 'database', id, kept: await kept.catch(() => null) })
  }
  const saveDatabase = (value: unknown): void => {
    const change = readHtmlBoxDatabaseChange(value)
    if (change) {
      // The device may refuse to store more; the pages open now still see the change.
      void saveHtmlBoxDatabase(change).catch(() => undefined)
      databaseListeners.forEach((listener) => listener(change, channel))
    }
  }
  const onOtherPage: DatabaseListener = (change, from) => {
    if (from !== channel && databases.has(change.name)) {
      post({ kind: 'database-changed', change })
    }
  }
  const onWindowMessage = (event: MessageEvent): void => {
    const message = readHtmlBoxGuestMessage(event.data, channel)
    if (!message) {
      return
    }
    if (message.kind === 'ready') {
      started = true
      stay()
    } else if (message.kind === 'store') {
      changeHtmlBoxStorage({ key: message.key, value: message.value }, channel)
    } else if (message.kind === 'snapshot') {
      settle(message.id, message.page)
    } else if (message.kind === 'database-read') {
      void readDatabase(message.id, message.name)
    } else if (message.kind === 'database-save') {
      saveDatabase(message.change)
    } else if (message.kind === 'database-remove') {
      void removeHtmlBoxDatabase(message.name).catch(() => undefined)
    }
    events.onMessage(message)
  }
  window.addEventListener('message', onWindowMessage)
  databaseListeners.add(onOtherPage)
  const unsubscribe = subscribeHtmlBoxStorage((change, from) => {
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
    snapshot(css) {
      const id = ++asked
      return new Promise((resolve) => {
        snapshots.set(id, resolve)
        setTimeout(settle, SNAPSHOT_TIMEOUT_MS, id, null)
        post({ kind: 'snapshot', id, css })
      })
    },
    close() {
      window.removeEventListener('message', onWindowMessage)
      databaseListeners.delete(onOtherPage)
      unsubscribe()
      stay()
      snapshots.forEach((resolve) => resolve(null))
    }
  }
}
