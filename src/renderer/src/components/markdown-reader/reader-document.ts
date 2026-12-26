import { createContext, useContext } from 'react'
import type { MarkdownDocument } from '../../../../shared/file-listing/file-document'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import type { DocumentGroup } from './documents/use-document-group'
import type { OpenPlace } from './documents/open-reader-document'

/** The document that a reader shows, for what is around the text and for what is in it. */
export type ReaderDocument = {
  file: OpenFile
  content: string
  kind: 'preview' | 'rich'
  /** All of the workspace. */
  documents: readonly MarkdownDocument[]
  group: DocumentGroup
  open: (document: MarkdownDocument, place: OpenPlace, anchor?: string) => void
}

export const ReaderDocumentContext = createContext<ReaderDocument | null>(null)

export function useReaderDocument(): ReaderDocument | null {
  return useContext(ReaderDocumentContext)
}
