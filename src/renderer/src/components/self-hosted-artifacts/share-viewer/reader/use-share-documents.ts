import { useEffect, useMemo, useState } from 'react'
import {
  documentsInOrder,
  documentTree,
  type DocumentFolder
} from '@/components/markdown-reader/documents/document-group'
import type { MarkdownDocument } from '../../../../../../shared/file-listing/file-document'
import {
  ARTIFACT_SHARE_DOCUMENTS_SEGMENT,
  ArtifactShareDocuments,
  type ArtifactShareRevision
} from '../../../../../../shared/self-hosted-artifacts/artifact-share-documents-contract'

export type SharedDocument = ArtifactShareDocuments['documents'][number]
export type ShareDocumentGroup = {
  /** Its last folder, or empty for the root of what is shared. */
  name: string
  tree: DocumentFolder
  inOrder: MarkdownDocument[]
  byPath: ReadonlyMap<string, SharedDocument>
  /** Only the folder of the document is listed, as there are too many to list. */
  isFolderOnly: boolean
}

/** A document that is alone is not listed, unless the others could not be. */
export const hasFileList = (group: ShareDocumentGroup | null): group is ShareDocumentGroup =>
  group !== null && (group.inOrder.length > 1 || group.isFolderOnly)

/** The address of a document beside the one that is open; the first segment is the link itself. */
export function shareDocumentHref(relativePath: string, heading?: string): string {
  const [, token = ''] = window.location.pathname.split('/')
  const path = relativePath.split('/').map(encodeURIComponent).join('/')
  return `/${token}/${path}${heading ? `#${encodeURIComponent(heading)}` : ''}`
}

async function fetchDocuments(): Promise<ArtifactShareDocuments | null> {
  try {
    const url = `/_share/${ARTIFACT_SHARE_DOCUMENTS_SEGMENT}${window.location.pathname}`
    const response = await fetch(url, { cache: 'no-store' })
    const parsed = response.ok ? ArtifactShareDocuments.safeParse(await response.json()) : null
    return parsed?.success ? parsed.data : null
  } catch {
    return null
  }
}

function toMarkdownDocument({ relativePath }: SharedDocument): MarkdownDocument {
  const basename = relativePath.slice(relativePath.lastIndexOf('/') + 1)
  return {
    filePath: relativePath,
    relativePath,
    basename,
    name: basename.replace(/\.[^.]+$/, '')
  }
}

/** The next document of the same group starts with what is listed already. */
let latest: ArtifactShareDocuments | null = null

/** Null until it is known, and for a computer whose Orca does not list them. */
export function useShareDocuments(
  relativePath: string,
  revision: ArtifactShareRevision | null
): ShareDocumentGroup | null {
  const [answer, setAnswer] = useState(() =>
    latest?.documents.some((document) => document.relativePath === relativePath) ? latest : null
  )
  useEffect(() => {
    let isCurrent = true
    const load = (): void => {
      if (document.visibilityState === 'visible') {
        void fetchDocuments().then((next) => {
          if (isCurrent && next) {
            latest = next
            setAnswer(next)
          }
        })
      }
    }
    load()
    // Read again on the way back to the page, as for the comments.
    document.addEventListener('visibilitychange', load)
    return () => {
      isCurrent = false
      document.removeEventListener('visibilitychange', load)
    }
  }, [relativePath, revision])
  return useMemo(() => {
    if (!answer) {
      return null
    }
    const tree = documentTree(answer.documents.map(toMarkdownDocument), answer.folder)
    return {
      name: answer.folder.slice(answer.folder.lastIndexOf('/') + 1),
      tree,
      inOrder: documentsInOrder(tree),
      byPath: new Map(answer.documents.map((document) => [document.relativePath, document])),
      isFolderOnly: answer.tooManyDocuments === true
    }
  }, [answer])
}
