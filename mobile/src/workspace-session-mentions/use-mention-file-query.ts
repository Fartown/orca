import { useEffect, useMemo, useState } from 'react'

/** An asynchronous search returns true and calls settled once it has delivered this query's paths. */
export type MentionFileSearch = (query: string, settled?: () => void) => true | void

export function useMentionFileQuery(query: string | null, search?: MentionFileSearch): boolean {
  const request = useMemo(
    () => (query !== null && search ? { query, search } : null),
    [query, search]
  )
  const [result, setResult] = useState<typeof request>(null)
  useEffect(() => {
    if (!request) {
      return
    }
    let active = true
    const settled = () => {
      if (active) {
        setResult(request)
      }
    }
    if (!request.search(request.query, settled)) {
      settled()
    }
    return () => {
      active = false
    }
  }, [request])
  return !!request && result !== request
}
