/**
 * One-call entry points for the editor's file loader, kept apart from `host-path-grant-seams.ts`
 * so the runtime file clients never import the editor's tab placement.
 */
import { placeAbsoluteTab } from '@/components/editor/file-ownership/absolute-tab-placement'
import type { RuntimeFileReadArgs } from '@/runtime/files/runtime-file-client-types'
import type { OpenFile } from '@/store/slices/editor/types/open-file'

type PlacementArgs = Parameters<typeof placeAbsoluteTab>[0]

/** A host-path-granted tab already holds its address; it never asks for a restore grant. */
export async function placeUnlessGranted(
  args: PlacementArgs & { tab: Pick<OpenFile, 'runtimeHostPathGrant'> }
): ReturnType<typeof placeAbsoluteTab> {
  return args.tab.runtimeHostPathGrant ? { kind: 'read' } : placeAbsoluteTab(args)
}

/** A host path outside the worktree is only addressable through its grant. */
export function withTabGrant(
  tab: Pick<OpenFile, 'runtimeHostPathGrant'> | undefined,
  args: Omit<RuntimeFileReadArgs, 'hostPathGrant'>
): RuntimeFileReadArgs {
  return { ...args, hostPathGrant: tab?.runtimeHostPathGrant }
}
