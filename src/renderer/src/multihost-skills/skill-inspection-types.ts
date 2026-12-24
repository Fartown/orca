import type { WorkbenchSkill } from '../../../shared/multihost-skills/workbench-contract'
import type { SkillLocation } from './skill-workbench-state'
import type { PlanTarget } from './SkillSyncPlan'
export const inspectorTabs = ['overview', 'edit', 'review', 'diff'] as const
export const comparisonSources = ['host', 'head', 'draft', 'agent'] as const
export type InspectorTab = (typeof inspectorTabs)[number]
export type Inspection = {
  name: string
  hostId: string
  tab: InspectorTab
  diff?: 'host' | 'agent' | 'head' | 'draft'
  agent?: string
  editAgent?: string
  targetKey?: string
  sharedOnly?: boolean
}

export type InspectorProps = {
  selection: Inspection
  locations: SkillLocation[]
  base: SkillLocation
  select: (v: Inspection) => void
  revision: number
  refresh: () => void
  plan: (targets: PlanTarget[]) => void
  expanded: boolean
  onExpand: () => void
}

export function inspectionSource(skill: WorkbenchSkill | undefined, selection: Inspection) {
  const forked =
    skill?.placements.filter((p) => p.state === 'copy' || p.state === 'disabled-copy') ?? []
  const independent = selection.editAgent
    ? forked.find((p) => p.agent === selection.editAgent)
    : !selection.sharedOnly && !skill?.canonical && skill?.sharedEnabled !== false
      ? (forked.find((p) => p.state === 'copy') ?? forked[0])
      : undefined
  const agent =
    selection.agent && selection.diff === 'agent'
      ? forked.find((p) => p.agent === selection.agent && p !== independent)
      : forked.find((p) => p !== independent)
  const sourceAgent = selection.editAgent ?? independent?.agent
  const readable = sourceAgent ? !!independent : !!skill?.canonical && !skill.error
  return { forked, independent, agent, sourceAgent, readable }
}
