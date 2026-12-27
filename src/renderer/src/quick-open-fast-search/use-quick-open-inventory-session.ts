import { useCallback, useEffect, useRef } from 'react'
import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'

/**
 * One id per opened search box, and a new one for each Refresh: the host rescans once for it, then
 * ranks each keystroke in memory.
 */
export function useQuickOpenInventorySession(enabled: boolean, refreshNonce: number): () => string {
  const session = useRef<string | null>(null)
  useEffect(() => {
    session.current = null
  }, [enabled, refreshNonce])
  return useCallback(() => {
    if (session.current === null) {
      session.current = createNonSecureContextUuid()
    }
    return session.current
  }, [])
}
