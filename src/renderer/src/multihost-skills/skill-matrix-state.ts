import type { WorkbenchSkill } from '../../../shared/multihost-skills/workbench-contract'
export function matrixCell(
  reachable: boolean,
  available: boolean,
  skill: WorkbenchSkill | undefined,
  base: WorkbenchSkill | undefined
) {
  if (!reachable) {
    return 'offline'
  }
  if (!available || skill?.error) {
    return 'unknown'
  }
  if (!skill) {
    return 'missing'
  }
  if (skill.placements.some((p) => p.state === 'copy' || p.state === 'disabled-copy')) {
    return 'fork'
  }
  if (!skill.version || !base?.version) {
    return 'unknown'
  }
  return skill.version === base.version ? 'same' : 'changed'
}
