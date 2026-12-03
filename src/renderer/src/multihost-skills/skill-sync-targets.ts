import { canRead, type Inventory, type SkillLocation } from './skill-workbench-state'
import type { PlanTarget } from './SkillSyncPlan'
export function syncTargets(
  base: SkillLocation | undefined,
  locations: SkillLocation[],
  inventoryFor: (location: SkillLocation) => Inventory
): PlanTarget[] {
  const baselineInventory = base && inventoryFor(base)
  const pendingTargets: PlanTarget[] =
    !base || !canRead(base) || !base.host.workbenchSupported || baselineInventory?.error
      ? []
      : (baselineInventory?.data?.skills ?? [])
          .filter((s) => s.canonical && s.version && !s.error)
          .flatMap((s) =>
            locations
              .filter((l) => {
                const inv = inventoryFor(l)
                if (
                  !canRead(l) ||
                  !l.host.workbenchSupported ||
                  l.host.id === base.host.id ||
                  !inv.data ||
                  inv.error ||
                  inv.pending
                ) {
                  return false
                }
                const dest = inv.data.skills.find((c) => c.name === s.name)
                return !dest?.error && dest?.version !== s.version
              })
              .map((location) => ({ source: base, location, name: s.name }))
          )
  return pendingTargets
}
