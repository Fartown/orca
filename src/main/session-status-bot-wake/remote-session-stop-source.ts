// Sessions on paired Orca Servers (an SSH host's managed server included). Each server observes its
// own panes; this computer hears its row-change notices and compares two of its listings.
// It reads a server only while the shared connection layer holds it in contact and its change
// stream is open, never retries a failed read, and treats regained contact as a new baseline.
import { createKeyedTrailingEdgeCoalescer } from '../runtime/client/events/keyed-trailing-edge-coalescer'
import {
  describeRelayHosts,
  relayHostFence,
  type DescribedRelayHost
} from '../runtime/mobile-desktop-relay/mobile-relay-host-descriptions'
import type { MobileDesktopRelayHostWatch } from '../runtime/mobile-desktop-relay/mobile-desktop-relay-hosts'
import {
  SERVER_FETCH_TIMEOUT_MS,
  fetchServerWorktreeRows
} from '../runtime/mobile-desktop-relay/server-worktree-fetch'
import {
  diffRemoteSessionRows,
  parseRemoteSessionKey,
  readRemoteSessionRows,
  remoteSessionKey,
  remoteSessionPhase,
  remoteSessionRowFacts,
  remoteSessionStopPhase,
  remoteSessionStopKind,
  type RemoteSessionKnown,
  type RemoteSessionRow
} from '../../shared/session-status-bot-wake/remote-session-rows'
import type { SessionStop } from '../../shared/session-status-bot-wake/session-stop-notice-rules'
import type { SessionStopNotice } from '../../shared/session-status-bot-wake/session-stop-notice-text'
import type { RemoteSessionHosts } from './remote-session-hosts'
import { readRemoteSessionMark } from './remote-session-read-mark'
import type { SessionStopReading, SessionStopSourceSink } from './session-stop-watch'

// Row notices arrive in bursts while an agent works; one listing per burst is enough for delays of seconds.
const READ_FLUSH_MS = 2_000
const READ_MAX_WAIT_MS = 5_000

type OpenWatch = { watch: MobileDesktopRelayHostWatch | null; closed: boolean; ready: boolean }

type WatchedServer = {
  host: DescribedRelayHost
  open: OpenWatch | null
  /** Null until the first listing after (re)gaining contact: that listing starts no stay. */
  known: Map<string, RemoteSessionKnown> | null
  reading: boolean
  readAgain: boolean
}

/** The paired servers as the desktop describes them now, and its shared streams and calls to them. */
export type RemoteSessionServers = Pick<
  RemoteSessionHosts,
  'call' | 'watchChanges' | 'onStatusChanged' | 'onCatalogChanged'
> & { describe: () => Promise<DescribedRelayHost[]> }

export function remoteSessionServers(hosts: RemoteSessionHosts): RemoteSessionServers {
  return {
    call: (host, method, params, options) => hosts.call(host, method, params, options),
    watchChanges: (host, expected, callbacks) => hosts.watchChanges(host, expected, callbacks),
    onStatusChanged: (listener) => hosts.onStatusChanged(listener),
    onCatalogChanged: (listener) => hosts.onCatalogChanged?.(listener) ?? (() => {}),
    describe: () => describeRelayHosts(hosts)
  }
}

export type RemoteSessionStopSourceDeps = { hosts: RemoteSessionServers } & SessionStopSourceSink

export type RemoteSessionStopSource = {
  /** Null unless the session's server is in contact now and lists it. */
  read: (stop: SessionStop) => Promise<SessionStopReading<SessionStopNotice> | null>
  stop: () => void
}

export function startRemoteSessionStopSource(
  deps: RemoteSessionStopSourceDeps
): RemoteSessionStopSource {
  const { hosts } = deps
  const servers = new Map<string, WatchedServer>()
  let stopped = false
  let reconciling = false
  let reconcileAgain = false

  const inContact = (server: WatchedServer): boolean =>
    server.open !== null && !server.open.closed && server.open.watch?.current() !== false

  const closeWatch = (server: WatchedServer): void => {
    const open = server.open
    server.open = null
    // The next contact starts over: what changed meanwhile is not replayed as new stops.
    server.known = null
    if (open) {
      open.closed = true
      open.watch?.close()
    }
  }

  const fetchRows = async (server: WatchedServer): Promise<RemoteSessionRow[] | null> => {
    const { host } = server
    const fetched = await fetchServerWorktreeRows(host.environmentId, (method, params) =>
      hosts.call(host, method, params, {
        timeoutMs: SERVER_FETCH_TIMEOUT_MS,
        expected: host.identity
      })
    )
    return fetched ? readRemoteSessionRows(fetched.rows) : null
  }

  const applyListing = (server: WatchedServer, rows: readonly RemoteSessionRow[]): void => {
    const environmentId = server.host.environmentId
    const keyOf = (paneKey: string): string => remoteSessionKey(environmentId, paneKey)
    const listed = new Map(rows.map((row) => [row.paneKey, row]))
    if (server.known === null) {
      // A stay timed before contact was lost goes on only if the server still reports that same stay.
      for (const key of deps.pendingKeys(
        (candidate) => parseRemoteSessionKey(candidate)?.environmentId === environmentId
      )) {
        const paneKey = parseRemoteSessionKey(key)?.paneKey
        const row = paneKey ? listed.get(paneKey) : undefined
        deps.observe(
          row
            ? { kind: 'observed', paneKey: key, phase: remoteSessionPhase(row.state) }
            : { kind: 'moved', paneKey: key, transition: null },
          row ? { stateStartedAt: row.stateStartedAt, excluded: true } : null
        )
      }
      // Starts no stay; an item following a session is still owed a state newer than itself.
      for (const row of rows) {
        deps.baseline({
          paneKey: keyOf(row.paneKey),
          phase: remoteSessionStopPhase(row.state),
          row: remoteSessionRowFacts(row)
        })
      }
    } else {
      for (const change of diffRemoteSessionRows(server.known, rows)) {
        deps.observe(
          {
            kind: 'moved',
            paneKey: keyOf(change.paneKey),
            transition: change.row ? remoteSessionStopKind(change.row.state) : null,
            ...(change.row ? { to: remoteSessionPhase(change.row.state) } : {})
          },
          change.row ? remoteSessionRowFacts(change.row) : null
        )
      }
    }
    server.known = new Map(
      rows.map((row) => [row.paneKey, { state: row.state, stateStartedAt: row.stateStartedAt }])
    )
  }

  const readListing = async (environmentId: string): Promise<void> => {
    const server = servers.get(environmentId)
    if (!server || stopped || !inContact(server)) {
      return
    }
    if (server.reading) {
      server.readAgain = true
      return
    }
    server.reading = true
    const open = server.open
    try {
      const rows = await fetchRows(server)
      // A failed read is not retried: the server's next notice, or regained contact, reads again.
      if (rows && !stopped && servers.get(environmentId) === server && server.open === open) {
        applyListing(server, rows)
      }
    } finally {
      server.reading = false
      if (server.readAgain) {
        server.readAgain = false
        coalescer.schedule(environmentId)
      }
    }
  }

  const coalescer = createKeyedTrailingEdgeCoalescer(
    (environmentId) => {
      readListing(environmentId).catch((error: unknown) =>
        console.warn('[session-status-bot-wake] a paired server could not be listed', error)
      )
    },
    { flushMs: READ_FLUSH_MS, maxWaitMs: READ_MAX_WAIT_MS }
  )

  const openWatch = (server: WatchedServer, host: DescribedRelayHost): void => {
    closeWatch(server)
    server.host = host
    const open: OpenWatch = { watch: null, closed: false, ready: false }
    server.open = open
    const key = host.environmentId
    const drop = (): void => {
      if (server.open === open) {
        closeWatch(server)
      }
    }
    const changed = (): void => {
      if (!open.closed) {
        coalescer.schedule(key)
      }
    }
    Promise.resolve(
      hosts.watchChanges(host, host.identity, {
        // The stream's ready is when its notices start: the baseline is read then, not before.
        onChange: () => {
          open.ready = true
          changed()
        },
        onRowsChanged: () => {
          if (open.ready) {
            changed()
          }
        },
        onClose: drop
      })
    ).then((watch) => {
      if (open.closed) {
        watch.close()
      } else {
        open.watch = watch
      }
    }, drop)
  }

  const reconcile = async (): Promise<void> => {
    if (reconciling) {
      reconcileAgain = true
      return
    }
    reconciling = true
    try {
      do {
        reconcileAgain = false
        const described = await hosts.describe()
        if (stopped) {
          return
        }
        const configured = new Set(described.map((host) => host.environmentId))
        for (const [environmentId, server] of servers) {
          if (!configured.has(environmentId)) {
            closeWatch(server)
            servers.delete(environmentId)
            coalescer.cancel(environmentId)
          }
        }
        for (const host of described) {
          // A server that publishes no row notices gives the watch nothing to hear; it is not polled.
          const watchable = host.health === 'available' && host.rowChanges === true
          let server = servers.get(host.environmentId)
          if (!watchable) {
            if (server) {
              closeWatch(server)
            }
            continue
          }
          if (!server) {
            server = { host, open: null, known: null, reading: false, readAgain: false }
            servers.set(host.environmentId, server)
          }
          if (
            !inContact(server) ||
            relayHostFence(server.host.identity) !== relayHostFence(host.identity)
          ) {
            openWatch(server, host)
          }
        }
      } while (reconcileAgain)
    } finally {
      reconciling = false
    }
  }

  const reconcileSafely = (): void => {
    reconcile().catch((error: unknown) =>
      console.warn('[session-status-bot-wake] paired servers could not be listed', error)
    )
  }

  // Contact changes and edits to the saved server list are the only things that reopen a watch.
  const stopStatus = hosts.onStatusChanged(reconcileSafely)
  const stopCatalog = hosts.onCatalogChanged?.(reconcileSafely)
  reconcileSafely()

  return {
    read: async (stop) => {
      const parsed = parseRemoteSessionKey(stop.paneKey)
      const server = parsed ? servers.get(parsed.environmentId) : undefined
      if (!parsed || !server || !inContact(server)) {
        return null
      }
      const rows = await fetchRows(server)
      const row = rows?.find((candidate) => candidate.paneKey === parsed.paneKey)
      if (!row || !inContact(server)) {
        return null
      }
      const acknowledgedAt = await readRemoteSessionMark(hosts, server.host, parsed.paneKey)
      if (!inContact(server)) {
        return null
      }
      return {
        facts: {
          stateStartedAt: row.stateStartedAt,
          phase: remoteSessionPhase(row.state),
          acknowledgedAt,
          excluded: row.excluded
        },
        notice: {
          ...stop,
          host: server.host.label,
          environmentId: parsed.environmentId,
          project: row.project,
          workspace: row.workspace,
          sessionName: row.sessionName,
          orcaSessionId: row.orcaSessionId,
          lastPrompt: row.lastPrompt,
          lastReply: row.lastReply,
          question: stop.kind === 'needs-input' ? row.question : ''
        }
      }
    },
    stop: () => {
      stopped = true
      stopStatus()
      stopCatalog?.()
      for (const server of servers.values()) {
        closeWatch(server)
      }
      servers.clear()
      coalescer.dispose()
    }
  }
}
