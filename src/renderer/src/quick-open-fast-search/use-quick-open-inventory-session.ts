import { useCallback, useEffect, useRef } from 'react'
import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'

/** One id per opened search box: the host rescans once for it, then ranks each keystroke in memory. */
export function useQuickOpenInventorySession(enabled: boolean): () => string {
  const session = useRef<string | null>(null)
  useEffect(() => {
    if (!enabled) {
      session.current = null
    }
  }, [enabled])
  return useCallback(() => {
    if (session.current === null) {
      session.current = createNonSecureContextUuid()
    }
    return session.current
  }, [])
}
