// No Node imports: the goal contracts and the renderer read this list too.

/** CLIs that can guard, judge or draft acceptance for a goal; each runs headless on the execution host. */
export const GOAL_GUARD_AGENTS = ['claude', 'codex', 'trae'] as const
export type GoalGuardAgent = (typeof GOAL_GUARD_AGENTS)[number]

export function isGoalGuardAgent(value: unknown): value is GoalGuardAgent {
  return GOAL_GUARD_AGENTS.some((agent) => agent === value)
}
