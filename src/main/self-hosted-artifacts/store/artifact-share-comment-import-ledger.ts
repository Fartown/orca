import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { readVersionedArtifactShareFileAsync } from './artifact-share-json-file'

const ImportRecord = lazyZodSchema(() =>
  z.object({
    version: z.string(),
    noteBody: z.string().nullable(),
    /** HTML imports keep a digest instead of a second copy of the text. */
    fingerprint: z.string().optional()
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
