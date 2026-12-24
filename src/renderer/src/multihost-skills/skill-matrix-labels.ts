import {
  Check,
  FileCheck,
  Link2,
  TriangleAlert,
  CircleOff,
  CircleHelp,
  CircleMinus,
  GitBranch,
  GitCompareArrows,
  MonitorOff
} from 'lucide-react'
import type { Translate } from '@/i18n/use-translate'
import type { WorkbenchSkill } from '../../../shared/multihost-skills/workbench-contract'
export const cellColors = {
  present: 'text-foreground',
  disabled: 'text-muted-foreground',
  external: 'text-muted-foreground',
  blocked: 'text-status-warning',
  same: 'text-status-success',
  changed: 'text-status-warning',
  fork: 'text-destructive',
  missing: 'text-muted-foreground',
  offline: 'text-muted-foreground',
  unknown: 'text-muted-foreground'
}
export const icons = {
  present: FileCheck,
  disabled: CircleOff,
  external: Link2,
  blocked: TriangleAlert,
  same: Check,
  missing: CircleMinus,
  changed: GitCompareArrows,
  fork: GitBranch,
  offline: MonitorOff,
  unknown: CircleHelp
}
export function matrixLabels(t: Translate, agent: string) {
  const labels = {
    present: t('multihostSkills.present', 'Installed'),
    external: t('multihostSkills.linkedEntry', 'External link'),
    disabled: t('multihostSkills.disabled', 'Disabled'),
    blocked: t('multihostSkills.unreadable', 'Cannot read'),
    all: t('multihostSkills.all', 'All'),
    same: t('multihostSkills.aligned', 'Aligned'),
    changed: t('multihostSkills.drift', 'Different'),
    missing: t('multihostSkills.missing', 'Missing'),
    fork: t('multihostSkills.fork', 'Agent copy'),
    offline: t('multihostSkills.offline', 'Offline'),
    unknown: t('multihostSkills.unknown', 'Unknown')
  }
  const placementLabel = (skill: WorkbenchSkill | undefined) => {
    if (!skill || agent === 'all') {
      return undefined
    }
    const p = skill.placements.find((item) => item.agent === agent)
    if (p?.runtime?.state === 'disabled' || p?.state === 'disabled-copy') {
      return labels.disabled
    }
    if (p?.runtime?.state === 'enabled') {
      return t('multihostSkills.available', 'Available')
    }
    if (p?.state === 'copy') {
      return t('multihostSkills.copy', 'Independent copy')
    }
    if (p?.state === 'external') {
      return labels.external
    }
    if (skill.sharedEnabled === false) {
      return labels.disabled
    }
    if (p?.state === 'linked') {
      return t('multihostSkills.linked', 'Linked')
    }
    if (p?.state === 'shared') {
      return t('multihostSkills.shared', 'Shared root')
    }
    return t('multihostSkills.absent', 'Absent')
  }
  return { labels, placementLabel }
}
