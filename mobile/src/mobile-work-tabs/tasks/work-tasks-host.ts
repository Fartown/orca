export type WorkTasksHostChoice =
  | { kind: 'use'; hostId: string }
  | { kind: 'ask' }
  | { kind: 'none' }

/**
 * Which paired desktop's task library the Tasks tab shows. A chosen desktop stays, even out of
 * contact (its page says so; the tab never swaps machines on its own); the one remembered from
 * last time is taken back once connected; a sole connected desktop needs no question. With
 * several and nothing remembered, the user picks.
 */
export function pickWorkTasksHost(args: {
  current: string | null
  /** Undefined until storage answers. */
  remembered: string | null | undefined
  connectedIds: readonly string[]
}): WorkTasksHostChoice {
  const { current, remembered, connectedIds } = args
  if (current) {
    return { kind: 'use', hostId: current }
  }
  if (remembered && connectedIds.includes(remembered)) {
    return { kind: 'use', hostId: remembered }
  }
  if (connectedIds.length === 1) {
    return { kind: 'use', hostId: connectedIds[0] }
  }
  return connectedIds.length > 1 ? { kind: 'ask' } : { kind: 'none' }
}
