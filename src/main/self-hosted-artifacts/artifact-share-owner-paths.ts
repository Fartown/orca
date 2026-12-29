import { realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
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

async function taskShareScope(
  workspaceRoot: string,
  sourcePath: string,
  filePath: string,
  tasks: readonly ArtifactShareTaskFolder[]
): Promise<{ rootPath: string; taskRoot?: string } | null> {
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
      relative(workspaceRoot, taskFolderRoot) !== '' &&
      (!member || relative(workspaceRoot, member.checkoutPath) !== '')
    ) {
      continue
    }
    if (member?.kind === 'folder') {
      const rootPath = await realpath(member.checkoutPath)
      if (rootPath !== (await realpath(member.sourcePath))) {
        throw denied('The linked task folder no longer points to the registered folder.')
      }
      return { rootPath }
    }

    const taskRoot = await realpath(taskFolderRoot)
    const taskPath = relativePathInsideRoot(taskRoot, filePath)
    if (!taskPath) {
      throw denied('This file is outside its task.')
    }
    // Resolve a nested checkout link or task-level alias to the member that owns the file.
    const originalPath = join(taskFolderRoot, taskPath)
    const target = findTaskShareMember(taskFolderRoot, originalPath, taskFolderMembers)
    if (!member && !target && relative(originalPath, sourcePath) === '') {
      return null
    }
    if (target?.kind !== 'git') {
      throw denied('This file is outside its task member.')
    }
    const rootPath = await realpath(target.checkoutPath)
    if (rootPath !== join(taskRoot, relative(taskFolderRoot, target.checkoutPath))) {
      throw denied('The registered checkout has moved.')
    }
    if (member && member !== target) {
      const nested = relativePathInsideRoot(member.sourcePath, target.sourcePath)
      const link = nested && join(member.checkoutPath, nested)
      if (
        !link ||
        !relativePathInsideRoot(link, sourcePath) ||
        (await realpath(link)) !== rootPath
      ) {
        throw denied('This is not a registered nested checkout.')
      }
    }
    return { rootPath, taskRoot }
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

export function isDeniedArtifactFile(path: string): boolean {
  return isDeniedArtifactSharePath(sep === '/' ? path : path.split(sep).join('/'))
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
  folderOnly?: boolean
  sharedRoots?: readonly string[]
  tasks?: readonly ArtifactShareTaskFolder[]
}): Promise<ArtifactShareOwnerTarget> {
  const workspaceRoot = input.folderOnly ? undefined : input.workspaceRoot
  const sharedRoots = input.folderOnly ? undefined : input.sharedRoots
  let rootPath: string
  let taskRoot: string | undefined
  let filePath: string
  let rootIsDirectory: boolean
  let fileIsFile: boolean
  try {
    filePath = await realpath(input.sourcePath)
    const task =
      workspaceRoot && input.tasks
        ? await taskShareScope(workspaceRoot, input.sourcePath, filePath, input.tasks)
        : null
    taskRoot = task?.taskRoot
    // Why the folder last: guessing a wider root (a Git repo at ~) could open far more than asked.
    rootPath =
      task?.rootPath ??
      (await realpath(
        workspaceRoot ??
          deepestSharedRootContaining(sharedRoots ?? [], filePath) ??
          dirname(filePath)
      ))
    const [rootStat, fileStat] = await Promise.all([stat(rootPath), stat(filePath)])
    rootIsDirectory = rootStat.isDirectory()
    fileIsFile = fileStat.isFile()
  } catch (error) {
    if (error instanceof ArtifactShareError) {
      throw error
    }
    throw denied('The file or its workspace no longer exists on this computer.')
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
  if (isDeniedArtifactFile(input.sourcePath) || isDeniedArtifactFile(filePath)) {
    throw denied('This file looks like it holds credentials, so it cannot be shared.')
  }
  if (taskRoot) {
    const taskPath = relativePathInsideRoot(taskRoot, filePath)
    if (!taskPath || !relativePathInsideRoot(taskRoot, rootPath)) {
      throw denied('This file is outside its task member.')
    }
    // Older desktops shared the whole task. Never recreate that wider scope after revocation.
    if (!sharedRoots?.includes(rootPath) && sharedRoots?.includes(taskRoot)) {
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
