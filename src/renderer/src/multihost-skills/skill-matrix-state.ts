import type { WorkbenchSkill } from '../../../shared/multihost-skills/workbench-contract'
export function matrixSource(skill: WorkbenchSkill | undefined, agent: string, filter = 'all') {
  const placement =
    agent === 'all'
      ? filter === 'fork' || (!skill?.canonical && skill?.sharedEnabled !== false)
        ? (skill?.placements.find((p) => p.state === 'copy') ??
          skill?.placements.find((p) => p.state === 'disabled-copy'))
        : undefined
      : skill?.placements.find((p) => p.agent === agent && p.state !== 'absent')
  const matches = !!skill && (agent === 'all' || !!placement)
  const independent = placement?.state === 'copy' || placement?.state === 'disabled-copy'
  const readable =
    matches &&
    !placement?.error &&
    (independent || (!!skill.canonical && !skill.error && placement?.state !== 'external'))
  return {
    matches,
    readable,
    editable: readable && placement?.state !== 'disabled-copy',
    editAgent: independent ? placement.agent : undefined
  }
}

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
