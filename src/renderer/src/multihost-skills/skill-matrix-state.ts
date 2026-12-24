import type { WorkbenchSkill } from '../../../shared/multihost-skills/workbench-contract'
export function matrixCell(
  reachable: boolean,
  available: boolean,
  skill: WorkbenchSkill | undefined,
  base: WorkbenchSkill | undefined,
  agent = 'all'
) {
  if (!reachable) {
    return 'offline'
  }
  if (!available) {
    return 'unknown'
  }
  if (!skill) {
    return 'missing'
  }
  if (skill.problem === 'link' || skill.problem === 'unsupported') {
    return 'external'
  }
  if (skill.error) {
    return 'blocked'
  }
  const placement = skill.placements.find((p) => p.agent === agent)
  if (placement?.error) {
    return 'blocked'
  }
  if (placement?.runtime?.state === 'disabled' || placement?.state === 'disabled-copy') {
    return 'disabled'
  }
  if (placement?.state === 'copy') {
    return 'fork'
  }
  if (placement?.state === 'external') {
    return 'external'
  }
  if (agent === 'all' && skill.placements.some((p) => p.state === 'copy')) {
    return 'fork'
  }
  if (skill.sharedEnabled === false) {
    return 'disabled'
  }
  if (agent !== 'all' && (!placement || placement.state === 'absent')) {
    return 'missing'
  }
  if (agent === 'all' && skill.placements.some((p) => p.state === 'disabled-copy')) {
    return skill.canonical ? 'fork' : 'disabled'
  }
  if (!skill.version && skill.placements.some((p) => p.state === 'external')) {
    return 'external'
  }
  if (skill.version && (!base?.version || base.error)) {
    return 'present'
  }
  if (!skill.version || !base?.version) {
    return 'unknown'
  }
  return skill.version === base.version ? 'same' : 'changed'
}
