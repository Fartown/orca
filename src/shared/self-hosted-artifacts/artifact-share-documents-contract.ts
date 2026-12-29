import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

/** The page asks `/_share/documents/<token>/<path>` which documents are read together with its own. */
export const ARTIFACT_SHARE_DOCUMENTS_SEGMENT = 'documents'

/** The page asks `/_share/revision/<token>/<path>` now and then whether there is anything new to load. */
export const ARTIFACT_SHARE_REVISION_SEGMENT = 'revision'

export const ArtifactShareRevision = lazyZodSchema(() =>
  z.object({ document: z.number(), comments: z.number() })
)
export type ArtifactShareRevision = z.infer<typeof ArtifactShareRevision>

/** Where the page keeps whether a reader chose dark or light. */
export const ARTIFACT_SHARE_THEME_KEY = 'orca.shareViewer.theme'

export const ArtifactShareDocuments = lazyZodSchema(() =>
  z.object({
    /** From the workspace root; '' is the root itself. */
    folder: z.string(),
    /** The shared folder has too many to list, so these are only the ones beside the document. */
    tooManyDocuments: z.boolean().optional(),
    documents: z.array(
      z.object({
        relativePath: z.string(),
        /** What it calls itself, unless it does not start with a title. */
        title: z.string().optional(),
        modifiedAt: z.number(),
        openComments: z.number().int().min(0)
      })
    )
  })
)
export type ArtifactShareDocuments = z.infer<typeof ArtifactShareDocuments>
