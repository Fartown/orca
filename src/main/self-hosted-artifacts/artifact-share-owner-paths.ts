import { realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, relative, sep } from 'node:path'
import type { TaskFolderMemberCheckout } from '../../shared/project/task-folder/task-folder-types'
import { isDeniedArtifactSharePath } from '../../shared/self-hosted-artifacts/artifact-share-denied-paths'
import {
  ARTIFACT_SHARE_ERROR_CODES,
  ArtifactShareError
} from '../../shared/self-hosted-artifacts/artifact-share-errors'

export type ArtifactShareOwnerTarget = {
  rootPath: string
  label: string
  relativePath: string
  reuseOnly?: boolean
}

type ArtifactShareTaskMember = Pick<
  TaskFolderMemberCheckout,
  'checkoutPath' | 'kind' | 'sourcePath'
>

export type ArtifactShareTaskFolder = {
  taskFolderRoot?: string
  taskFolderMembers?: readonly ArtifactShareTaskMember[]
}

export function findTaskShareMember(
  workspaceRoot: string,
  sourcePath: string,
  members: ArtifactShareTaskFolder['taskFolderMembers']
) {
  let member: ArtifactShareTaskMember | undefined
  for (const candidate of members ?? []) {
    if (
      relativePathInsideRoot(member?.checkoutPath ?? workspaceRoot, candidate.checkoutPath) &&
      relativePathInsideRoot(candidate.checkoutPath, sourcePath)
    ) {
      member = candidate
    }
  }
  return member
}

function taskShareScope(
  workspaceRoot: string,
  sourcePath: string,
  tasks: readonly ArtifactShareTaskFolder[]
) {
  for (const { taskFolderRoot, taskFolderMembers } of tasks) {
    if (
      !taskFolderRoot ||
      !taskFolderMembers?.length ||
      !relativePathInsideRoot(taskFolderRoot, sourcePath)
    ) {
      continue
    }
    const member = findTaskShareMember(taskFolderRoot, sourcePath, taskFolderMembers)
    if (
      member &&
      (relative(workspaceRoot, taskFolderRoot) === '' ||
        relative(workspaceRoot, member.checkoutPath) === '')
    ) {
      return { member, taskFolderRoot }
    }
  }
  return null
}

function denied(message: string): ArtifactShareError {
  return new ArtifactShareError(ARTIFACT_SHARE_ERROR_CODES.pathDenied, message)
}

/** Relative path inside a canonical root with `/` separators, or null when it escapes the root. */
export function relativePathInsideRoot(rootPath: string, targetPath: string): string | null {
  const rel = relative(rootPath, targetPath)
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return null
  }
  return sep === '/' ? rel : rel.split(sep).join('/')
}

/** Deepest already-shared root holding the file, so a share without a workspace reuses its token. */
function deepestSharedRootContaining(
  sharedRoots: readonly string[],
  filePath: string
): string | null {
  let best: string | null = null
  for (const root of sharedRoots) {
    if (relativePathInsideRoot(root, filePath) !== null && (!best || root.length > best.length)) {
      best = root
    }
  }
  return best
}

/**
 * Resolves what sharing a file would open, on the computer that owns it. Both paths are
 * canonicalized first so a symlinked file cannot extend a share beyond its workspace.
 */
export async function resolveArtifactShareOwnerTarget(input: {
  workspaceRoot?: string
  sourcePath: string
  sharedRoots?: readonly string[]
  tasks?: readonly ArtifactShareTaskFolder[]
}): Promise<ArtifactShareOwnerTarget> {
  let rootPath: string
  let taskRoot: string | undefined
  let linkedFolder: string | undefined
  let filePath: string
  let rootIsDirectory: boolean
  let fileIsFile: boolean
  try {
    filePath = await realpath(input.sourcePath)
    const task =
      input.workspaceRoot && input.tasks
        ? taskShareScope(input.workspaceRoot, input.sourcePath, input.tasks)
        : null
    if (task?.member.kind === 'folder') {
      // Folder companions are links to a registered project folder outside the task.
      linkedFolder = await realpath(task.member.sourcePath)
    } else if (task) {
      taskRoot = await realpath(task.taskFolderRoot)
    }
    // Why the folder last: guessing a wider root (a Git repo at ~) could open far more than asked.
    rootPath = await realpath(
      task?.member.checkoutPath ??
        input.workspaceRoot ??
        deepestSharedRootContaining(input.sharedRoots ?? [], filePath) ??
        dirname(filePath)
    )
    const [rootStat, fileStat] = await Promise.all([stat(rootPath), stat(filePath)])
    rootIsDirectory = rootStat.isDirectory()
    fileIsFile = fileStat.isFile()
  } catch {
    throw denied('The file or its workspace no longer exists on this computer.')
  }
  if (linkedFolder && linkedFolder !== rootPath) {
    throw denied('The linked task folder no longer points to the registered folder.')
  }
  if (!rootIsDirectory) {
    throw denied('The workspace is not a directory.')
  }
  if (!fileIsFile) {
    throw denied('Only files can be shared.')
  }
  const relativePath = relativePathInsideRoot(rootPath, filePath)
  if (relativePath === null) {
    throw denied('The file is outside its workspace.')
  }
  if (isDeniedArtifactSharePath(relativePath)) {
    throw denied('This file looks like it holds credentials, so it cannot be shared.')
  }
  if (taskRoot) {
    const taskPath = relativePathInsideRoot(taskRoot, filePath)
    if (
      !taskPath ||
      !relativePathInsideRoot(taskRoot, rootPath) ||
      isDeniedArtifactSharePath(taskPath)
    ) {
      throw denied('This file is outside its task member.')
    }
    // Older desktops shared the whole task. Never recreate that wider scope after revocation.
    if (!input.sharedRoots?.includes(rootPath) && input.sharedRoots?.includes(taskRoot)) {
      return {
        rootPath: taskRoot,
        label: basename(taskRoot) || taskRoot,
        relativePath: taskPath,
        reuseOnly: true
      }
    }
  }
  return { rootPath, label: basename(rootPath) || rootPath, relativePath }
}
