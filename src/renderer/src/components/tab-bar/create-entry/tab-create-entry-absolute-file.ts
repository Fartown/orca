import { detectLanguage } from '../../../../../shared/editor-language/editor-language-detect'
import {
  getTabEntryCannotOpenDirectoryMessage,
  getTabEntryFileNotFoundMessage
} from './tab-create-entry-copy'
import { toWorktreeRelativePath } from '../../../../../shared/terminal/links/terminal-links'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import { resolveAbsoluteTabEntryReach } from '../../../runtime-host-path/host-path-grant-seams'
import { worktreeHostFoldsUnicodeSpellings } from '@/runtime/hosts/platform/worktree-host-folds-unicode-spellings'
import { isUncHostAccessCancelledError } from '../../../../../shared/file-access/local-file-access'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import {
  validateNewTabEntryAbsolutePath,
  type TabEntryLocalPlatform
} from './tab-create-entry-path-validation'
import type { statUserOpenedPath } from '@/lib/files/access/user-opened-local-path'

type AbsoluteFileOperations = {
  assertAbsolutePathAllowed: () => void
  openFile: (
    file: Omit<OpenFile, 'id' | 'isDirty'>,
    options?: { preview?: boolean; targetGroupId?: string }
  ) => void
  statUserOpenedPath: typeof statUserOpenedPath
  requestHostPathGrant: (
    context: RuntimeFileOperationArgs,
    absolutePath: string
  ) => Promise<{ grantId: string; absolutePath: string }>
}

export async function openAbsoluteTabEntryFile(args: {
  context: RuntimeFileOperationArgs
  groupId: string
  operations: AbsoluteFileOperations
  filePath: string
  localPlatform: TabEntryLocalPlatform
  worktreeId: string
  worktreePath: string
}): Promise<void> {
  const filePath = validateNewTabEntryAbsolutePath(args.filePath, args.localPlatform)
  args.operations.assertAbsolutePathAllowed()
  const worktreeRelativePath = toWorktreeRelativePath(filePath, args.worktreePath, {
    foldUnicode: worktreeHostFoldsUnicodeSpellings(args.worktreeId, args.worktreePath)
  })
  let escapesWorktree = false
  let uncHostAccessCancelled = false
  let reach: Awaited<ReturnType<typeof resolveAbsoluteTabEntryReach>>
  try {
    reach = await resolveAbsoluteTabEntryReach({
      context: args.context,
      filePath,
      worktreeRelativePath,
      requestHostPathGrant: args.operations.requestHostPathGrant,
      statRuntimePath: async (context, path) => {
        try {
          const stat = await args.operations.statUserOpenedPath(context, path)
          escapesWorktree = stat.escapesWorktree
          return stat
        } catch (error) {
          uncHostAccessCancelled = isUncHostAccessCancelledError(error)
          throw error
        }
      },
      copy: {
        fileNotFound: getTabEntryFileNotFoundMessage,
        cannotOpenDirectory: getTabEntryCannotOpenDirectoryMessage
      }
    })
  } catch (error) {
    // Why: a declined UNC host prompt is the user's answer, not a missing file.
    if (uncHostAccessCancelled) {
      return
    }
    throw error
  }
  args.operations.assertAbsolutePathAllowed()

  const openedPath = reach.openedPath
  // Why: a project link out of the project keeps its absolute path, so it reads as user-named.
  const relativePath = escapesWorktree ? openedPath : worktreeRelativePath || openedPath
  // Why: SSH and paired-runtime paths belong to another machine; only those need an owner stamp.
  const clientLocal = args.context.target.kind === 'local' && !args.context.connectionId
  const externalSshTargetId =
    relativePath === filePath &&
    !clientLocal &&
    args.context.target.kind === 'local' &&
    args.context.connectionId
      ? args.context.connectionId
      : undefined
  args.operations.openFile(
    {
      filePath: openedPath,
      relativePath,
      worktreeId: args.worktreeId,
      language: detectLanguage(openedPath),
      mode: 'edit',
      // Why: an absolute SSH path outside the worktree otherwise looks identical to a
      // client-local external file when the editor reloads or restores (terminal links stamp it too).
      ...(externalSshTargetId ? { externalSshTargetId } : {}),
      // Why stamped on the tab: every later read and save has to address the file the same way
      // this open did, and the grant is the only address it has.
      ...(reach.grant ? { runtimeHostPathGrant: reach.grant } : {})
    },
    { preview: false, targetGroupId: args.groupId }
  )
}
