import type { GoalStatus } from '../../../../shared/goals/goal-control-contract'
import {
  offeredGoalGuardAgents,
  type GoalGuardAgent
} from '../../../../shared/goals/goal-guard-agents'

// Product names of the judge CLIs; not copy, so they stay out of the catalog.
const GUARD_CLI_LABELS: Record<GoalGuardAgent, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  trae: 'Trae'
}

/** An older host's contract rejects a guard it does not run, so only its own are offered. */
export function goalGuardOptions(
  supports: GoalStatus['supports'] | null
): { value: GoalGuardAgent; label: string }[] {
  return offeredGoalGuardAgents(supports).map((value) => ({
    value,
    label: GUARD_CLI_LABELS[value]
  }))
}
