import { getIntlLocale } from '@/i18n/i18n'
import type { MarkdownDocument } from '../../../../../shared/file-listing/file-document'
import { isInFolder, parentFolder } from '../../../../../shared/markdown-reader/document-group'

export { documentGroup, parentFolder } from '../../../../../shared/markdown-reader/document-group'

export type DocumentFolder = {
  /** From the workspace root; '' is the root itself. */
  path: string
  /** Folders with nothing else in them are one row, `tests / cases`. */
  name: string
  folders: DocumentFolder[]
  documents: MarkdownDocument[]
  total: number
}

export function documentTree(documents: readonly MarkdownDocument[], root: string): DocumentFolder {
  const byName = new Intl.Collator(getIntlLocale(), { numeric: true, sensitivity: 'base' })
  const folders = new Map<string, DocumentFolder>()
  const folderAt = (path: string): DocumentFolder => {
    const known = folders.get(path)
    if (known) {
      return known
    }
    const folder: DocumentFolder = {
      path,
      name: path.slice(path.lastIndexOf('/') + 1),
      folders: [],
      documents: [],
      total: 0
    }
    folders.set(path, folder)
    if (path !== root) {
      folderAt(parentFolder(path)).folders.push(folder)
    }
    return folder
  }
  const tree = folderAt(root)
  for (const document of documents) {
    if (isInFolder(document.relativePath, root)) {
      folderAt(parentFolder(document.relativePath)).documents.push(document)
    }
  }
  const settle = (folder: DocumentFolder): DocumentFolder => {
    folder.folders = folder.folders.map(settle).toSorted((a, b) => byName.compare(a.name, b.name))
    folder.documents.sort((a, b) => byName.compare(a.name, b.name))
    folder.total =
      folder.documents.length + folder.folders.reduce((sum, { total }) => sum + total, 0)
    const [only] = folder.folders
    return folder !== tree && only && folder.folders.length === 1 && folder.documents.length === 0
      ? { ...only, name: `${folder.name} / ${only.name}` }
      : folder
  }
  return settle(tree)
}

/** In the order they are listed, for the previous and the next one. */
export function documentsInOrder({ documents, folders }: DocumentFolder): MarkdownDocument[] {
  return [...documents, ...folders.flatMap(documentsInOrder)]
}
