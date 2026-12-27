import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { withFileTransactionLock } from '../../filesystem/file-transaction-lock'
import { writeCommentData } from './artifact-share-comment-file'
import {
  ARTIFACT_SHARE_FILE_VERSION,
  readVersionedArtifactShareFileAsync
} from './artifact-share-json-file'

const ImportRecord = lazyZodSchema(() =>
  z.object({
    version: z.string(),
    noteBody: z.string().nullable(),
    /** HTML imports keep a digest instead of a second copy of the text. */
    fingerprint: z.string().optional(),
    /** The answers and the state both sides had when they were last brought together. */
    thread: z
      .object({ page: z.string(), resolved: z.boolean(), readerReplies: z.array(z.string()) })
      .optional()
  })
)
export type ArtifactShareCommentImportRecord = z.infer<typeof ImportRecord>

const StoredImportLedger = lazyZodSchema(() =>
  z.object({
    version: z.number().int(),
    /** Ledgers before edit sync listed ids only; those notes are never rewritten. */
    importedCommentIds: z.array(z.string()).optional(),
    imported: z.record(z.string(), ImportRecord).optional()
  })
)

export async function readArtifactShareCommentImportLedger(
  path: string
): Promise<Map<string, ArtifactShareCommentImportRecord>> {
  const stored = await readVersionedArtifactShareFileAsync(path, StoredImportLedger)
  const ledger = new Map<string, ArtifactShareCommentImportRecord>()
  for (const id of stored?.importedCommentIds ?? []) {
    ledger.set(id, { version: '', noteBody: null })
  }
  for (const [id, record] of Object.entries(stored?.imported ?? {})) {
    ledger.set(id, record)
  }
  return ledger
}

/** Serialize the read and the merge too, so an old importer cannot overwrite a later receipt. */
export function withArtifactShareCommentImportLedger(
  path: string,
  sync: (
    ledger: ReadonlyMap<string, ArtifactShareCommentImportRecord>,
    records: Map<string, ArtifactShareCommentImportRecord>
  ) => Promise<void>
): Promise<void> {
  return withFileTransactionLock(path, async () => {
    const ledger = await readArtifactShareCommentImportLedger(path)
    const records = new Map<string, ArtifactShareCommentImportRecord>()
    await sync(ledger, records)
    if (!records.size) {
      return
    }
    for (const [id, record] of records) {
      ledger.set(id, record)
    }
    await writeCommentData(path, {
      version: ARTIFACT_SHARE_FILE_VERSION,
      imported: Object.fromEntries(ledger)
    })
  })
}
