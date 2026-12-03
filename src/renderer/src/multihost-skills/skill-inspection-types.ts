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
