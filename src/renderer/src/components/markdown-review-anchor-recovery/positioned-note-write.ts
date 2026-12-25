import type { StateCreator } from 'zustand'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { getReachableRuntimeEnvironmentIds } from '@/hooks/ipc-events/runtime-events/runtime-environment-subscription-selection'
import { ensureLocalRuntimeCapabilities } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import { writeDiffCommentsToHost } from '@/store/slices/diff-comments/diff-comment-host-write'
import {
  readOwnedDiffComments,
  type DiffCommentOwner
} from '@/store/slices/diff-comments/diff-comment-owner'
import {
  enqueueDiffCommentHostWrite,
  reconcileDiffCommentQueueFloor
} from '@/store/slices/diff-comments/diff-comment-persistence'
import type { AppState } from '@/store/types'
import { sameReviewNoteRevision } from '../../../../shared/file-review/diff-comment-mutation'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import type { RuntimeCapability } from '../../../../shared/remote-runtime/protocol/protocol-version'
import { REVIEW_NOTE_POSITIONS_RUNTIME_CAPABILITY } from '../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'

/** The server that keeps a copy's notes; null when this computer does. */
export function noteHostEnvironmentId(owner: DiffCommentOwner): string | null {
  return owner.kind === 'folder'
    ? owner.runtimeEnvironmentId
    : owner.authority.endpoint.kind === 'environment'
      ? owner.authority.endpoint.environmentId
      : null
}

/** The host to write to if it can keep these fields; null while it is out of contact. */
export async function noteHostWriter(
  state: AppState,
  owner: DiffCommentOwner,
  capability: RuntimeCapability
) {
  const environmentId = noteHostEnvironmentId(owner)
  if (environmentId && !getReachableRuntimeEnvironmentIds(state).includes(environmentId)) {
    return null
  }
  const status = environmentId
    ? state.runtimeStatusByEnvironmentId.get(environmentId)?.status
    : null
  if (environmentId && !status?.runtimeId) {
    return null
  }
  const capabilities = environmentId ? status?.capabilities : await ensureLocalRuntimeCapabilities()
  if (capabilities === null) {
    return null
  }
  return capabilities?.includes(capability)
    ? { runtimeId: status?.runtimeId }
    : ('unsupported' as const)
}

export function reportNoteWriteFailure(notify: boolean, unsupported = false): false {
  if (!notify) {
    return false
  }
  if (unsupported) {
    toast.error(
      translate(
        'markdownReviewAnchorRecovery.hostUpdate',
        'Update Orca on the workspace host to save comment positions.'
      )
    )
  } else {
    toast.error(translate('auto.components.editor.diffCommentSaveFailed', 'Failed to save comment'))
  }
  return false
}

function detached(note: DiffComment): DiffComment {
  return {
    ...note,
    ...(note.markdownImport && { markdownImport: { ...note.markdownImport, detached: true } }),
    ...(note.htmlImport && { htmlImport: { ...note.htmlImport, detached: true } })
  }
}

export function matchesExpectedNotes(
  expected: readonly DiffComment[],
  notes: readonly DiffComment[],
  count: number
): boolean {
  const byId = new Map(expected.map((n) => [n.id, n]))
  return (
    byId.size === count &&
    notes.length === count &&
    notes.every((note) => {
      const original = byId.get(note.id)
      return original && sameReviewNoteRevision(original, note)
    })
  )
}

/** Only send the changed ids. Never let an unrelated optimistic write become their base. */
export async function writePositionedNotes(
  set: Parameters<StateCreator<AppState>>[0],
  get: () => AppState,
  owner: DiffCommentOwner,
  before: DiffComment[],
  requested: DiffComment[],
  notify = true
): Promise<DiffComment[] | null> {
  let unsupported = false
  let receipt: DiffComment[] | null = null
  try {
    await enqueueDiffCommentHostWrite(owner, async () => {
      const writer = await noteHostWriter(get(), owner, REVIEW_NOTE_POSITIONS_RUNTIME_CAPABILITY)
      if (writer === 'unsupported') {
        unsupported = true
        return
      }
      const current = readOwnedDiffComments(get(), owner)
      if (!writer || !current) {
        return
      }
      const base = new Map(before.map((n) => [n.id, n]))
      const shown = new Map(current.map((n) => [n.id, n]))
      if (
        !before.every((n) => {
          const item = shown.get(n.id)
          return item && sameReviewNoteRevision(n, item)
        })
      ) {
        return
      }
      const next = requested.map(detached)
      const saved = await writeDiffCommentsToHost(
        owner,
        {
          diffCommentsBase: before,
          diffComments: next
        },
        writer
      )
      if (!saved) {
        return
      }
      const held = new Map(saved.map((n) => [n.id, n]))
      const edits = new Map(next.map((n) => [n.id, n]))
      const confirmed =
        before.every((n) => edits.has(n.id) || !held.has(n.id)) &&
        next.every((n) => {
          const item = held.get(n.id)
          // The host can already have the first attempt's creation time after a lost reply.
          return (
            item &&
            sameReviewNoteRevision(item, base.has(n.id) ? n : { ...n, createdAt: item.createdAt })
          )
        })
      reconcileDiffCommentQueueFloor(set, owner, (notes) => {
        let changed = false
        const result = notes.flatMap((n) => {
          const original = base.get(n.id)
          if (!original || !sameReviewNoteRevision(original, n)) {
            return [n]
          }
          const actual = held.get(n.id)
          if (!actual && edits.has(n.id)) {
            return [n]
          }
          changed = true
          return actual ? [actual] : []
        })
        if (confirmed && !before.length) {
          const ids = new Set(notes.map((n) => n.id))
          for (const n of next) {
            if (!ids.has(n.id)) {
              result.push(held.get(n.id)!)
              changed = true
            }
          }
        }
        return changed ? result : null
      })
      if (confirmed) {
        receipt = next.map((n) => held.get(n.id)!)
      }
    })
  } catch (error) {
    console.error('Failed to save positioned notes:', error)
  }
  if (!receipt) {
    reportNoteWriteFailure(notify, unsupported)
  }
  return receipt
}
