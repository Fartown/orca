import { join } from 'node:path'
import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import { hasOwnNoteThread } from '../../shared/markdown-reader/note-thread-changes'
import type { NoteThreadChange } from '../../shared/markdown-reader/note-thread'
import { relativePathInsideRoot } from '../../shared/file-access/cross-platform-path'
import {
  localWorkspace,
  refreshCatalog,
  saveNotes,
  type ArtifactShareCommentImportRuntime,
  type ImportWorktree
} from './artifact-share-note-workspace'
import {
  isThreadSynced,
  syncThread,
  threadOnPage,
  type SharedThread
} from './artifact-share-thread'
import {
  withArtifactShareCommentImportLedger,
  type ArtifactShareCommentImportRecord
} from './store/artifact-share-comment-import-ledger'
import {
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
  /** Notes answered or resolved in Orca since; every one of them when it starts. */
  changedNotes?: ReadonlySet<string> | 'all'
}): Promise<number> {
  const { changedNotes = new Set<string>() } = input
  let refreshed: Promise<unknown> | undefined
  const failures: unknown[] = []
  let changed = 0
  await withArtifactShareCommentImportLedger(input.ledgerPath, async (ledger, records) => {
    for (const file of await listArtifactShareCommentFiles(input.home)) {
      if (
        !file.comments.some(
          (comment) =>
            needsSync(comment, ledger) ||
            !isThreadSynced(comment, ledger.get(comment.id)) ||
            changedNotes === 'all' ||
            changedNotes.has(artifactShareReviewNoteId(comment.id))
        ) &&
        !file.deletedIds.some((id) => ledger.get(id)?.version !== DELETED_VERSION)
      ) {
        continue
      }
      try {
        const absolutePath = join(file.rootPath, file.relativePath)
        const worktree = await localWorkspace(
          input.runtime,
          absolutePath,
          (refreshed ??= refreshCatalog(input.runtime))
        )
        const path = worktree && relativePathInsideRoot(worktree.path, absolutePath)
        if (worktree && path) {
          changed += await withCurrentArtifactShareCommentFile(
            input.home,
            file,
            (current, saveThreads) =>
              syncCommentFile(input.runtime, worktree, path, current, ledger, records, saveThreads)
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
  records: Map<string, ArtifactShareCommentImportRecord>,
  saveThreads: (threads: ReadonlyMap<string, SharedThread>) => Promise<void>
): Promise<number> {
  const base = worktree.diffComments ?? []
  let notes = base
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
      !hasOwnNoteThread(current) &&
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
    const saved = await saveNotes(runtime, worktree, {
      diffComments: next,
      diffCommentsBase: base
    })
    notes = saved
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
  const threads = await syncThreads(runtime, worktree, file, notes, ledger, saveThreads)
  for (const [id, record] of pending) {
    records.set(id, { ...record, thread: threads.get(id) ?? ledger.get(id)?.thread })
  }
  for (const [id, thread] of threads) {
    const record = ledger.get(id)
    if (record && !pending.has(id)) {
      records.set(id, { ...record, thread })
    }
  }
  return changed
}

/** The workspace first: when either write fails, the ledger stays behind and the next run finds the same. */
async function syncThreads(
  runtime: ArtifactShareCommentImportRuntime,
  worktree: ImportWorktree,
  file: StoredArtifactShareCommentFile,
  notes: readonly DiffComment[],
  ledger: Ledger,
  saveThreads: (threads: ReadonlyMap<string, SharedThread>) => Promise<void>
): Promise<Map<string, ArtifactShareCommentImportRecord['thread']>> {
  const notesById = new Map(notes.map((note) => [note.id, note]))
  const synced = new Map<string, ArtifactShareCommentImportRecord['thread']>()
  const shared = new Map<string, SharedThread>()
  const noteThreadChanges: NoteThreadChange[] = []
  for (const comment of file.comments) {
    const note = notesById.get(artifactShareReviewNoteId(comment.id))
    if (!note) {
      synced.set(comment.id, threadOnPage(comment))
      continue
    }
    const thread = syncThread(comment, note, ledger.get(comment.id))
    synced.set(comment.id, thread.synced)
    noteThreadChanges.push(...thread.noteChanges)
    if (thread.shared) {
      shared.set(comment.id, thread.shared)
    }
  }
  if (noteThreadChanges.length > 0) {
    await saveNotes(runtime, worktree, { noteThreadChanges })
  }
  await saveThreads(shared)
  return synced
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
      !hasOwnNoteThread(note) &&
      untouchedReviewNote(note)
  )
  if (!removable.length) {
    return 0
  }
  const ids = new Set(removable.map((note) => note.id))
  const saved = await saveNotes(runtime, worktree, {
    diffComments: base.filter((note) => !ids.has(note.id)),
    diffCommentsBase: base
  })
  const remaining = new Set(saved.map((note) => note.id))
  return removable.filter((note) => !remaining.has(note.id)).length
}
