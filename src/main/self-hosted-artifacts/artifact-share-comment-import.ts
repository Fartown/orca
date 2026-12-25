import { createHash } from 'node:crypto'
import { mkdirSync, watch, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import { hasNoteThread } from '../../shared/markdown-reader/note-thread-changes'
import { relativePathInsideRoot } from '../../shared/file-access/cross-platform-path'
import { folderIdOfSelector } from '../../shared/workspace/identity/workspace-scope'
import {
  OWNER_RPC_CALLER_SCOPE,
  type RpcCallerScope
} from '../runtime/rpc/callers/rpc-caller-scope'
import type { ArtifactShareCommentImportRecord } from './store/artifact-share-comment-import-ledger'
import {
  withArtifactShareCommentImportLedger,
  listArtifactShareCommentFiles,
  withCurrentArtifactShareCommentFile,
  type StoredArtifactShareCommentFile
} from './store/artifact-share-comments'
import {
  artifactShareReviewNoteId,
  needsSync,
  commentVersion,
  toReviewNote,
  untouchedReviewNote
} from './artifact-share-review-note'
import {
  artifactShareCommentImportLedgerPath,
  artifactShareCommentsDir
} from './store/artifact-share-store-layout'

const IMPORT_DEBOUNCE_MS = 300

type ImportWorktree = { id: string; path: string; hostId?: string; diffComments?: DiffComment[] }

/** The slice of the workspace runtime that owns review notes on this computer. */
export type ArtifactShareCommentImportRuntime = {
  peekPublishedWorkspaceFileTarget(request: {
    absolutePath: string
    executionHostId: 'local'
  }): { worktree: ImportWorktree; executionHostId: string } | null | undefined
  listManagedWorktrees(repo: undefined, limit: number): Promise<unknown>
  updateFolderWorkspace(
    id: string,
    updates: { diffComments: DiffComment[]; diffCommentsBase: DiffComment[] },
    options: { requireUniqueId: true }
  ): Promise<{ diffComments?: DiffComment[] } | null>
  showManagedWorktree(selector: string, requiredHostId?: 'local'): Promise<ImportWorktree>
  updateManagedWorktreeMeta(
    selector: string,
    updates: { diffComments: DiffComment[]; diffCommentsBase: DiffComment[] },
    writer: RpcCallerScope | undefined
  ): Promise<{ diffComments?: DiffComment[] } | void>
}

async function localWorkspace(
  runtime: ArtifactShareCommentImportRuntime,
  absolutePath: string
): Promise<ImportWorktree | null> {
  const request = { absolutePath, executionHostId: 'local' } as const
  // A published snapshot can predate a newly added workspace. Let the catalog refresh it first.
  await runtime.listManagedWorktrees(undefined, 1)
  const target = runtime.peekPublishedWorkspaceFileTarget(request)
  if (target?.executionHostId !== 'local') {
    return null
  }
  const { worktree } = target
  return folderIdOfSelector(worktree.id)
    ? worktree
    : runtime.showManagedWorktree(`id:${worktree.id}`, 'local')
}

async function saveNotes(
  runtime: ArtifactShareCommentImportRuntime,
  worktree: ImportWorktree,
  diffComments: DiffComment[]
): Promise<DiffComment[]> {
  const mutation = { diffComments, diffCommentsBase: worktree.diffComments ?? [] }
  const folderId = folderIdOfSelector(worktree.id)
  const saved = folderId
    ? await runtime.updateFolderWorkspace(folderId, mutation, { requireUniqueId: true })
    : await runtime.updateManagedWorktreeMeta(`id:${worktree.id}`, mutation, OWNER_RPC_CALLER_SCOPE)
  if (folderId && !saved) {
    throw new Error('The folder workspace is no longer available')
  }
  if (saved) {
    return saved.diffComments ?? []
  }
  return (await runtime.showManagedWorktree(`id:${worktree.id}`, 'local')).diffComments ?? []
}

const DELETED_VERSION = 'deleted'

type Ledger = ReadonlyMap<string, ArtifactShareCommentImportRecord>

/**
 * Keeps review notes in step with reader comments: new comments become notes, an author's edit
 * or delete follows to a note nobody changed in Orca. Comments for files no workspace here
 * contains wait, so they arrive once that workspace is added.
 */
export async function importArtifactShareComments(input: {
  home: string
  ledgerPath: string
  runtime: ArtifactShareCommentImportRuntime
}): Promise<number> {
  const failures: unknown[] = []
  let changed = 0
  await withArtifactShareCommentImportLedger(input.ledgerPath, async (ledger, records) => {
    for (const file of await listArtifactShareCommentFiles(input.home)) {
      if (
        !file.comments.some((comment) => needsSync(comment, ledger)) &&
        !file.deletedIds.some((id) => ledger.get(id)?.version !== DELETED_VERSION)
      ) {
        continue
      }
      try {
        const absolutePath = join(file.rootPath, file.relativePath)
        const worktree = await localWorkspace(input.runtime, absolutePath)
        const path = worktree && relativePathInsideRoot(worktree.path, absolutePath)
        if (worktree && path) {
          changed += await withCurrentArtifactShareCommentFile(input.home, file, (current) =>
            syncCommentFile(input.runtime, worktree, path, current, ledger, records)
          )
        }
      } catch (error) {
        // A failed workspace write must not advance that file's ledger or block other files.
        failures.push(error)
      }
    }
  })
  if (failures.length > 0) {
    throw failures[0]
  }
  return changed
}

async function syncCommentFile(
  runtime: ArtifactShareCommentImportRuntime,
  worktree: ImportWorktree,
  filePath: string,
  file: StoredArtifactShareCommentFile,
  ledger: Ledger,
  records: Map<string, ArtifactShareCommentImportRecord>
): Promise<number> {
  const base = worktree.diffComments ?? []
  const notesById = new Map(base.map((note) => [note.id, note]))
  const pending = new Map<string, ArtifactShareCommentImportRecord>()
  const changes = new Map<string, DiffComment | null>()
  for (const comment of file.comments) {
    if (!needsSync(comment, ledger)) {
      continue
    }
    const record = ledger.get(comment.id)
    const note = toReviewNote(worktree.id, filePath, comment)
    const current = notesById.get(note.id)
    const version = commentVersion(comment)
    pending.set(comment.id, { version, noteBody: null })
    if (!current && record) {
      // A cleared or delivered note stays gone even when a reader edits the public comment.
      continue
    }
    if (current) {
      const baseline = current.markdownImport ?? current.htmlImport
      if (!baseline || !untouchedReviewNote(current) || current.filePath !== filePath) {
        continue
      }
      // Recover a workspace write that succeeded just before a ledger write failed.
      if (Date.parse(baseline.version) >= Date.parse(version)) {
        pending.set(comment.id, {
          version: baseline.version,
          fingerprint: baseline.fingerprint,
          noteBody: null
        })
        continue
      }
    }
    changes.set(note.id, note)
    pending.set(comment.id, {
      version,
      noteBody: null,
      fingerprint: (note.markdownImport ?? note.htmlImport)?.fingerprint
    })
  }
  for (const id of file.deletedIds) {
    const record = ledger.get(id)
    if (record?.version === DELETED_VERSION) {
      continue
    }
    const noteId = artifactShareReviewNoteId(id)
    const current = notesById.get(noteId)
    if (
      current &&
      current.filePath === filePath &&
      (!record || record.fingerprint) &&
      !hasNoteThread(current) &&
      untouchedReviewNote(current)
    ) {
      changes.set(noteId, null)
    }
    pending.set(id, { version: DELETED_VERSION, noteBody: null })
  }
  let changed = 0
  if (changes.size) {
    const next = base.flatMap((note) => {
      const update = changes.get(note.id)
      return update === null ? [] : [update ?? note]
    })
    for (const [id, note] of changes) {
      if (note && !notesById.has(id)) {
        next.push(note)
      }
    }
    const saved = await saveNotes(runtime, worktree, next)
    const savedById = new Map(saved.map((note) => [note.id, note]))
    for (const [id, note] of changes) {
      const actual = savedById.get(id)
      if (
        note
          ? actual?.body === note.body &&
            (actual.markdownImport ?? actual.htmlImport)?.fingerprint ===
              (note.markdownImport ?? note.htmlImport)?.fingerprint
          : !actual
      ) {
        changed++
      }
    }
  }
  for (const [id, record] of pending) {
    records.set(id, record)
  }
  return changed
}

/**
 * Watches this computer's comment folder; the share server and this importer meet on disk, so
 * whichever Orca serves the link, the Orca that owns the workspace adds the notes.
 */
export function startArtifactShareCommentImport(input: {
  home: string
  userDataPath: string
  runtime: ArtifactShareCommentImportRuntime
  onError: (error: unknown) => void
}): () => void {
  const profileKey = createHash('sha256').update(input.userDataPath).digest('hex').slice(0, 16)
  const ledgerPath = artifactShareCommentImportLedgerPath(input.home, profileKey)
  let queue: Promise<void> = Promise.resolve()
  let timer: NodeJS.Timeout | null = null
  let stopped = false
  const run = (): void => {
    queue = queue
      .then(async () => {
        if (!stopped) {
          await importArtifactShareComments({
            home: input.home,
            ledgerPath,
            runtime: input.runtime
          })
        }
      })
      .catch(input.onError)
  }
  let watcher: FSWatcher | null = null
  try {
    mkdirSync(artifactShareCommentsDir(input.home), { recursive: true, mode: 0o700 })
    watcher = watch(artifactShareCommentsDir(input.home), (_event, filename) => {
      if (filename && !filename.endsWith('.json')) {
        return
      }
      if (timer) {
        clearTimeout(timer)
      }
      timer = setTimeout(run, IMPORT_DEBOUNCE_MS)
    })
    watcher.on('error', input.onError)
  } catch (error) {
    input.onError(error)
  }
  run()
  return () => {
    stopped = true
    if (timer) {
      clearTimeout(timer)
    }
    watcher?.close()
  }
}

/** A CLI deletion on this computer removes only proven, untouched imported copies. */
export async function removeArtifactShareReviewNotes(
  runtime: ArtifactShareCommentImportRuntime,
  absolutePath: string,
  commentIds: readonly string[]
): Promise<number> {
  const worktree = await localWorkspace(runtime, absolutePath)
  if (!worktree || commentIds.length === 0) {
    return 0
  }
  const filePath = relativePathInsideRoot(worktree.path, absolutePath)
  if (!filePath) {
    return 0
  }
  const noteIds = new Set(commentIds.map(artifactShareReviewNoteId))
  const base = worktree.diffComments ?? []
  const removable = base.filter(
    (note) =>
      noteIds.has(note.id) &&
      note.filePath === filePath &&
      !hasNoteThread(note) &&
      untouchedReviewNote(note)
  )
  if (!removable.length) {
    return 0
  }
  const ids = new Set(removable.map((note) => note.id))
  const saved = await saveNotes(
    runtime,
    worktree,
    base.filter((note) => !ids.has(note.id))
  )
  const remaining = new Set(saved.map((note) => note.id))
  return removable.filter((note) => !remaining.has(note.id)).length
}
