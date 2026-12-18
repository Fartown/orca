import { useMemo } from 'react'

type NameMatches = ((query: string) => boolean) | undefined

/** The member and session name tests, held as the trigger scan's two trailing arguments. */
export function useMentionNameMatchers(
  memberNameMatches: NameMatches,
  sessionNameMatches: NameMatches
): readonly [NameMatches, NameMatches] {
  return useMemo(
    () => [memberNameMatches, sessionNameMatches] as const,
    [memberNameMatches, sessionNameMatches]
  )
}
