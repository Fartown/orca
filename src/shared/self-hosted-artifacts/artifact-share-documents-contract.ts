import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

/** The page asks `/_share/documents/<token>/<path>` which documents are read together with its own. */
export const ARTIFACT_SHARE_DOCUMENTS_SEGMENT = 'documents'

export const ArtifactShareDocuments = lazyZodSchema(() =>
  z.object({
    /** From the workspace root; '' is the root itself. */
    folder: z.string(),
    documents: z.array(
      z.object({
        relativePath: z.string(),
        modifiedAt: z.number(),
        openComments: z.number().int().min(0)
      })
    )
  })
)
export type ArtifactShareDocuments = z.infer<typeof ArtifactShareDocuments>
