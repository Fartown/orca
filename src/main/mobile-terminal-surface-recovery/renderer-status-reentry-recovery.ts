import {
  rendererStatusOccupantKey,
  type RendererStatusOccupant
} from '../../shared/agent-status/renderer-status-publication'

/**
 * Unretire an occupant that re-enters graph membership after a transient drop or PTY rebound.
 * Returns true when main previously discarded a row the renderer may still believe is current,
 * so the replica should request a fresh snapshot to recover unchanged idle rows.
 */
export function unretireReenteredOccupants(
  retired: Set<string>,
  member: RendererStatusOccupant,
  hadPriorMember: boolean
): boolean {
  let recovered = retired.delete(rendererStatusOccupantKey(member))
  // Only a pane returning from absence can reclaim a retired unbound key; A -> B swaps keep it retired.
  if (!hadPriorMember && member.rendererPtyId !== null) {
    const unboundKey = rendererStatusOccupantKey({ ...member, rendererPtyId: null })
    if (retired.delete(unboundKey)) {
      recovered = true
    }
  }
  return recovered
}
