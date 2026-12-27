import fs from 'node:fs/promises'
import path from 'node:path'
import { isBinaryBuffer } from '../../shared/file-preview/binary-buffer'
import { readLocalFilePrefix } from '../filesystem/local-file-io/local-regular-file-read'
import { runTaskFolderGit } from '../runtime/workspaces/task-folder/task-folder-git'
import { assertRepoRelativeFilePath } from './repo-file-path'

const MAX_DIFF_PREVIEW_BYTES = 48_000

async function readUntrackedTextPreview(filePath: string): Promise<string | null> {
  const fh = await fs.open(filePath, 'r')
  try {
    const prefix = await readLocalFilePrefix(fh, MAX_DIFF_PREVIEW_BYTES)
    return isBinaryBuffer(prefix) ? null : prefix.toString('utf8')
  } finally {
    await fh.close()
  }
}

/**
 * Text diff of one working-tree file in an authorized repository root: staged and unstaged changes,
 * or a preview of an untracked file. Capped so a large file cannot flood the panel.
 */
export async function readRepoWorkingTreeFileDiff(
  repoRootPath: string,
  args: { filePath: string; untracked?: boolean }
): Promise<{ diff: string }> {
  const normalizedRel = assertRepoRelativeFilePath(args.filePath)

  if (args.untracked) {
    const fileReal = await fs.realpath(path.join(repoRootPath, ...normalizedRel.split('/')))
    const rel = path.relative(repoRootPath, fileReal)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('File path outside repository root')
    }
    const stat = await fs.stat(fileReal)
    const text = stat.isDirectory() ? null : await readUntrackedTextPreview(fileReal)
    if (text === null) {
      return { diff: '' }
    }
    const suffix = stat.size > MAX_DIFF_PREVIEW_BYTES ? '\n... (file preview truncated)' : ''
    const lines = text.split('\n').map((line) => `+${line}`)
    return { diff: `--- /dev/null\n+++ b/${normalizedRel}\n${lines.join('\n')}${suffix}` }
  }

  const [stagedDiff, unstagedDiff] = await Promise.all([
    runTaskFolderGit(repoRootPath, ['diff', '--cached', '--', normalizedRel]).catch(() => ''),
    runTaskFolderGit(repoRootPath, ['diff', '--', normalizedRel]).catch(() => '')
  ])
  const diff =
    stagedDiff.trim() && unstagedDiff.trim()
      ? `=== Staged (will be committed) ===\n${stagedDiff.trimEnd()}\n\n=== Unstaged (not in commit) ===\n${unstagedDiff.trimEnd()}`
      : stagedDiff.trim()
        ? stagedDiff
        : unstagedDiff
  const trimmed =
    diff.length > MAX_DIFF_PREVIEW_BYTES
      ? `${diff.slice(0, MAX_DIFF_PREVIEW_BYTES)}\n... (diff truncated)`
      : diff
  return { diff: trimmed }
}
