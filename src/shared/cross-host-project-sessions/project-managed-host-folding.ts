import { toRuntimeExecutionHostId, toSshExecutionHostId } from '../execution-host/execution-host'
import { getManagedOrcadSshTargetId } from '../execution-host/managed-orcad-execution-host'
import type { ManagedHostFoldResolution } from './project-selectors'
import type { HostCatalogSnapshot, PairedEnvironmentDescriptor, SshTargetSnapshot } from './types'

export function resolveManagedHostFolding(args: {
  snapshots: readonly HostCatalogSnapshot[]
  sshTargets: readonly SshTargetSnapshot[]
  pairedEnvironments: readonly PairedEnvironmentDescriptor[]
}): ManagedHostFoldResolution {
  const foldedToHostId = new Map<string, string>()
  const labelOverrideByHostId = new Map<string, string>()
  const mergedAwayHostIds = new Set<string>()

  const fetchedEndpoints = new Set(args.snapshots.map((s) => s.endpointHostId))
  const sshById = new Map(args.sshTargets.map((target) => [target.id, target]))

  for (const env of args.pairedEnvironments) {
    const targetId = getManagedOrcadSshTargetId(env)
    if (!targetId) {
      continue
    }
    const sshTarget = sshById.get(targetId)
    if (!sshTarget) {
      continue
    }
    const sshHostId = toSshExecutionHostId(targetId)
    const runtimeHostId = toRuntimeExecutionHostId(env.id.trim())
    const hasRuntimeFetched = fetchedEndpoints.has(runtimeHostId)
    const onRelay = sshTarget.state?.managedServer?.kind === 'relay'

    if (onRelay && sshTarget.connected) {
      labelOverrideByHostId.set(sshHostId, sshTarget.name)
      if (hasRuntimeFetched) {
        foldedToHostId.set(runtimeHostId, sshHostId)
        mergedAwayHostIds.add(runtimeHostId)
      }
    } else if (hasRuntimeFetched) {
      foldedToHostId.set(sshHostId, runtimeHostId)
      mergedAwayHostIds.add(sshHostId)
      labelOverrideByHostId.set(runtimeHostId, sshTarget.name)
    }
  }

  return { foldedToHostId, labelOverrideByHostId, mergedAwayHostIds }
}
