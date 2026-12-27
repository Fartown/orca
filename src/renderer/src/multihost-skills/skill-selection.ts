import type { Inspection } from './skill-inspection-types'
import {
  locationKey,
  inventoryReady,
  type SkillLocation,
  type Inventory
} from './skill-workbench-state'

type Lookup = (location: SkillLocation) => Inventory

export function bindSelection(
  next: Inspection,
  locations: SkillLocation[],
  inventoryFor: Lookup
): Inspection {
  const location = locations.find((l) => l.host.id === next.hostId)
  if (!location) {
    return next
  }
  const targetKey = locationKey(location)
  const skill = inventoryFor(location).data?.skills.find((s) => s.name === next.name)
  const editing = next.tab !== 'overview'
  const preferredCopy =
    editing &&
    !(next.sharedOnly && next.targetKey === targetKey) &&
    skill &&
    !skill.canonical &&
    skill.sharedEnabled !== false
      ? (skill.placements.find((p) => p.state === 'copy') ??
        skill.placements.find((p) => p.state === 'disabled-copy'))
      : undefined
  const editAgent = next.editAgent ?? preferredCopy?.agent
  const agent =
    next.agent ??
    (next.diff === 'agent'
      ? skill?.placements.find(
          (p) => p.agent !== editAgent && (p.state === 'copy' || p.state === 'disabled-copy')
        )?.agent
      : undefined)
  return { ...next, targetKey, editAgent, agent, sharedOnly: editing && !editAgent }
}

export function resolveSelection(
  selection: Inspection,
  locations: SkillLocation[],
  base: SkillLocation | undefined,
  names: string[],
  inventoryFor: Lookup
) {
  const requested = locations.find((l) => l.host.id === selection.hostId)
  const unavailable =
    !!selection.name &&
    (!requested || (!!selection.targetKey && selection.targetKey !== locationKey(requested)))
  const keep =
    !!selection.name &&
    (selection.tab !== 'overview' ||
      names.includes(selection.name) ||
      (requested && !inventoryReady(requested, inventoryFor(requested))))
  const chosenName = keep ? selection.name : (names[0] ?? '')
  const preferred =
    chosenName && !keep
      ? locations.find((l) =>
          inventoryFor(l).data?.skills.some((s) => s.name === chosenName && !s.error)
        )
      : undefined
  const selectedLocation = unavailable ? undefined : (preferred ?? requested ?? base)
  const selected: Inspection = {
    ...(keep ? selection : { tab: 'overview' as const }),
    hostId: selectedLocation?.host.id ?? selection.hostId,
    name: chosenName
  }
  return { selectedLocation, chosenName, selected, unavailable }
}
