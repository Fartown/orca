import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import type { RpcClient } from '../../transport/rpc-client'
import { WorkSessionHostReader, type WorkSessionHostReading } from './work-session-host-reader'
import type { WorkSession } from './work-session-model'

export type WorkSessionsState = {
  sessions: WorkSession[]
  /** At least one host answered; until then the list shows nothing rather than "empty". */
  loaded: boolean
  historyMayHaveMore: boolean
  loadMoreHistory: () => void
  /** Re-read one host after a write there, if it is in contact. */
  refreshHost: (hostId: string) => void
}

/**
 * Every paired host's sessions in one list. Hosts come and go with the home's client set; each is
 * read only while connected. A host that goes out of contact keeps its last reading so the list
 * can grey it out instead of calling its sessions ended.
 */
export function useWorkSessions(
  clients: readonly { hostId: string; client: RpcClient }[],
  inView: boolean
): WorkSessionsState {
  const [readings, setReadings] = useState<Record<string, WorkSessionHostReading>>({})
  const inViewRef = useRef(inView)
  inViewRef.current = inView
  const readers = useRef(new Map<string, WorkSessionHostReader>())
  const isInView = useCallback(() => inViewRef.current, [])

  useEffect(() => {
    const wanted = new Map(clients.map((entry) => [entry.hostId, entry.client]))
    for (const [hostId, reader] of readers.current) {
      if (!wanted.has(hostId) || reader.client !== wanted.get(hostId)) {
        reader.stop()
        readers.current.delete(hostId)
      }
    }
    for (const [hostId, client] of wanted) {
      if (readers.current.has(hostId)) {
        continue
      }
      const reader = new WorkSessionHostReader(hostId, client, isInView, (reading) =>
        setReadings((previous) => ({ ...previous, [hostId]: reading }))
      )
      readers.current.set(hostId, reader)
      reader.start()
    }
    setReadings((previous) => {
      const kept = Object.entries(previous).filter(([hostId]) => wanted.has(hostId))
      return kept.length === Object.keys(previous).length ? previous : Object.fromEntries(kept)
    })
  }, [clients, isInView])

  useEffect(() => {
    if (!inView) {
      return
    }
    const refreshAll = () => {
      for (const reader of readers.current.values()) {
        reader.refresh()
      }
    }
    refreshAll()
    // Back in front: the live reads stopped while the app was away.
    const foreground = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        refreshAll()
      }
    })
    return () => foreground.remove()
  }, [inView])

  useEffect(() => {
    const owned = readers.current
    return () => {
      for (const reader of owned.values()) {
        reader.stop()
      }
      owned.clear()
    }
  }, [])

  const sessions = useMemo(
    () => Object.values(readings).flatMap((reading) => reading.sessions),
    [readings]
  )
  const historyMayHaveMore = Object.values(readings).some((reading) => reading.historyMayHaveMore)
  const loadMoreHistory = useCallback(() => {
    for (const [hostId, reading] of Object.entries(readings)) {
      if (reading.historyMayHaveMore) {
        readers.current.get(hostId)?.loadMoreHistory()
      }
    }
  }, [readings])

  const refreshHost = useCallback((hostId: string) => readers.current.get(hostId)?.refresh(), [])

  return {
    sessions,
    refreshHost,
    loaded: Object.keys(readings).length > 0,
    historyMayHaveMore,
    loadMoreHistory
  }
}
