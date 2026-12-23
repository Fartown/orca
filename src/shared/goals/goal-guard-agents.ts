// No imports: the goal contracts, the renderer and the remote client capability lists read this file.

/** CLIs that can guard, judge or draft acceptance for a goal; each runs headless on the execution host. */
export const GOAL_GUARD_AGENTS = ['claude', 'codex', 'trae'] as const
export type GoalGuardAgent = (typeof GOAL_GUARD_AGENTS)[number]

/** The guards hosts and clients from before TRAE accept; their contracts reject any other name. */
export const LEGACY_GOAL_GUARD_AGENTS: readonly GoalGuardAgent[] = ['claude', 'codex']

// Clients that parse every guard above send this; a host leaves newer guards out of what it sends one that doesn't.
export const GOAL_TRAE_GUARD_CLIENT_CAPABILITY = 'goals.trae-guard.v1' as const

export function isGoalGuardAgent(value: unknown): value is GoalGuardAgent {
  return GOAL_GUARD_AGENTS.some((agent) => agent === value)
}

/** Guards an execution host runs, from its `goals.status`; a host that lists none predates TRAE. */
export function offeredGoalGuardAgents(
  supports: { guardAgents?: readonly string[] } | null | undefined
): GoalGuardAgent[] {
  const listed = supports?.guardAgents
  return listed
    ? GOAL_GUARD_AGENTS.filter((agent) => listed.includes(agent))
    : [...LEGACY_GOAL_GUARD_AGENTS]
}
