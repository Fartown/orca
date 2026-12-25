import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { noteHostEnvironmentId } from '@/components/markdown-review-anchor-recovery/positioned-note-write'
import {
  ensureLocalRuntimeCapabilities,
  readLocalRuntimeCapabilitiesOrUnknown,
  subscribeLocalRuntimeCapabilityObservation
} from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import { runtimeHostConnectionStateForEntry } from '@/runtime/hosts/connections/runtime-host-connection-state'
import type { DiffCommentOwner } from '@/store/slices/diff-comments/diff-comment-owner'
import { useRuntimeHostStatusViewSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { isConnectedRuntimeHostState } from '../../../../../shared/remote-runtime/host-status/runtime-host-connection-state'
import type { RuntimeEnvironmentStatus } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import { REVIEW_NOTE_THREADS_RUNTIME_CAPABILITY } from '../../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'

export type NoteThreadSupport = 'supported' | 'unsupported' | 'unknown'

function supportIn(capabilities: readonly string[] | null | undefined): NoteThreadSupport {
  return !capabilities
    ? 'unknown'
    : capabilities.includes(REVIEW_NOTE_THREADS_RUNTIME_CAPABILITY)
      ? 'supported'
      : 'unsupported'
}

function serverSupport(entry: RuntimeEnvironmentStatus | undefined): NoteThreadSupport {
  // A status with no capability list comes from a host older than this one.
  return entry?.status && isConnectedRuntimeHostState(runtimeHostConnectionStateForEntry(entry))
    ? supportIn(entry.status.capabilities ?? [])
    : 'unknown'
}

/** Whether the host that keeps these notes can keep replies; `unknown` while it is out of contact. */
export function useNoteThreadSupport(owner: DiffCommentOwner | null): NoteThreadSupport {
  const environmentId = owner && noteHostEnvironmentId(owner)
  const onServer = useRuntimeHostStatusViewSelector(environmentId, serverSupport)
  const readLocal = useCallback(() => supportIn(readLocalRuntimeCapabilitiesOrUnknown()), [])
  const onThisComputer = useSyncExternalStore(
    subscribeLocalRuntimeCapabilityObservation,
    readLocal,
    readLocal
  )
  const keptHere = owner !== null && environmentId === null
  useEffect(() => {
    if (keptHere) {
      void ensureLocalRuntimeCapabilities()
    }
  }, [keptHere])
  return !owner ? 'unknown' : keptHere ? onThisComputer : onServer
}
