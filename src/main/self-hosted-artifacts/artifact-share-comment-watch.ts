import { createHash } from 'node:crypto'
import { mkdirSync, watch, type FSWatcher } from 'node:fs'
import { importArtifactShareComments } from './artifact-share-comment-import'
import type { ArtifactShareCommentImportRuntime } from './artifact-share-note-workspace'
import {
  artifactShareCommentImportLedgerPath,
  artifactShareCommentsDir
} from './store/artifact-share-store-layout'
import { onSharedThreadsChanged } from './workspace-review-notes'

const IMPORT_DEBOUNCE_MS = 300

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
  let changedNotes: Set<string> | 'all' = 'all'
  const run = (): void => {
    queue = queue
      .then(async () => {
        if (!stopped) {
          const taken = changedNotes
          changedNotes = new Set()
          await importArtifactShareComments({
            home: input.home,
            ledgerPath,
            runtime: input.runtime,
            changedNotes: taken
          })
        }
      })
      .catch(input.onError)
  }
  const schedule = (): void => {
    if (timer) {
      clearTimeout(timer)
    }
    timer = setTimeout(run, IMPORT_DEBOUNCE_MS)
  }
  const unsubscribe = onSharedThreadsChanged((noteIds) => {
    if (changedNotes !== 'all') {
      changedNotes = new Set([...changedNotes, ...noteIds])
    }
    schedule()
  })
  let watcher: FSWatcher | null = null
  try {
    mkdirSync(artifactShareCommentsDir(input.home), { recursive: true, mode: 0o700 })
    watcher = watch(artifactShareCommentsDir(input.home), (_event, filename) => {
      if (filename && !filename.endsWith('.json')) {
        return
      }
      schedule()
    })
    watcher.on('error', input.onError)
  } catch (error) {
    input.onError(error)
  }
  run()
  return () => {
    stopped = true
    unsubscribe()
    if (timer) {
      clearTimeout(timer)
    }
    watcher?.close()
  }
}
