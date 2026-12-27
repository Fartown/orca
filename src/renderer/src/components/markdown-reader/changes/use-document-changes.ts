import type { ReaderDocument } from '../reader-document'
import { useReaderSnapshot } from '../reader-session'
import { useSeenChanges, type SeenChanges } from './seen-versions'

export type DocumentChanges = SeenChanges & {
  /** Whether they can be shown in the text; else they are marked beside it. */
  isInText: boolean
}

export function useDocumentChanges({
  file,
  content
}: Pick<ReaderDocument, 'file' | 'content'>): DocumentChanges {
  const seen = useSeenChanges(file, content)
  // Only a part of a long preview is drawn at a time.
  const isLong = useReaderSnapshot(({ view }) => view?.isLong ?? false)
  return { ...seen, isInText: seen.before !== null && !isLong }
}
