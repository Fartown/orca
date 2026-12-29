import type { ArtifactShareStatusResult } from '../../shared/self-hosted-artifacts/artifact-share-contract'
import type { HandlerContext } from '../dispatch/dispatch'
import { resolveArtifactShareCliHost } from './artifact-share-cli-target'

/** Whether files can be shared on the local network from here. Not knowing counts as off. */
export async function isLocalNetworkSharingOn(ctx: HandlerContext): Promise<boolean> {
  try {
    const { result } = await ctx.client.call<ArtifactShareStatusResult>(
      'artifactShare.hostStatus',
      { executionHostId: resolveArtifactShareCliHost(process.env) },
      { timeoutMs: 2_000 }
    )
    // A port that is taken or a failed start is explained by `artifacts share` itself.
    return ['serving', 'port-conflict', 'failed'].includes(result.service.state)
  } catch {
    return false
  }
}
