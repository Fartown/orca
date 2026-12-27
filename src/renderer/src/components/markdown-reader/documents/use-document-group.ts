import { useMemo, useState } from 'react'
import type { MarkdownDocument } from '../../../../../shared/file-listing/file-document'
import {
  documentGroup,
  documentsInOrder,
  documentTree,
  type DocumentFolder
} from './document-group'

export type DocumentGroup = {
  /** The folder that is listed, and the one that is listed unless the reader chose another. */
  folder: string
  ownFolder: string
  tree: DocumentFolder
  inOrder: MarkdownDocument[]
  choose: (folder: string) => void
}

/** The folder that was chosen in a workspace, until a document outside of it is opened. */
const chosenFolders = new Map<string, string>()

export function useDocumentGroup(
  workspace: string,
  documents: readonly MarkdownDocument[],
  current: string
): DocumentGroup {
  const [chosen, setChosen] = useState(() => chosenFolders.get(workspace))
  const ownFolder = useMemo(
    () =>
      documentGroup(
        documents.map(({ relativePath }) => relativePath),
        current
      ),
    [documents, current]
  )
  const isInChosen = chosen === '' || (chosen && current.startsWith(`${chosen}/`))
  const folder = chosen !== undefined && isInChosen ? chosen : ownFolder
  const tree = useMemo(() => documentTree(documents, folder), [documents, folder])
  const inOrder = useMemo(() => documentsInOrder(tree), [tree])
  return useMemo(
    () => ({
      folder,
      ownFolder,
      tree,
      inOrder,
      choose: (next) => {
        if (next === ownFolder) {
          chosenFolders.delete(workspace)
          setChosen(undefined)
        } else {
          chosenFolders.set(workspace, next)
          setChosen(next)
        }
      }
    }),
    [folder, ownFolder, tree, inOrder, workspace]
  )
}
