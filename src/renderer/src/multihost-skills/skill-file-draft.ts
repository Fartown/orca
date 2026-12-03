import type {
  WorkbenchFile,
  WorkbenchPackage
} from '../../../shared/multihost-skills/workbench-contract'
import { sameFile } from './skill-file-diff'

type DraftChanges = { expectedVersion: string | null; edits: WorkbenchFile[]; deleted: string[] }
export type FileDraft = DraftChanges | { expectedVersion: string | null; files: WorkbenchFile[] }

export function filesWithDraft(base: WorkbenchFile[], draft: FileDraft | null) {
  if (!draft) {
    return base
  }
  if ('files' in draft) {
    return draft.files
  }
  const files = new Map(base.map((file) => [file.path, file]))
  for (const path of draft.deleted) {
    files.delete(path)
  }
  for (const file of draft.edits) {
    files.set(file.path, file)
  }
  return [...files.values()].sort((a, b) => a.path.localeCompare(b.path))
}

export function changeDraftFile(
  base: WorkbenchPackage,
  draft: FileDraft | null,
  path: string,
  file?: WorkbenchFile
): DraftChanges | null {
  const original = new Map(base.files.map((f) => [f.path, f]))
  let edits: WorkbenchFile[] = []
  let deleted: string[] = []
  if (draft && 'files' in draft) {
    const paths = new Set(draft.files.map((f) => f.path))
    edits = draft.files.filter((f) => !sameFile(f, original.get(f.path)))
    deleted = base.files.map((f) => f.path).filter((p) => !paths.has(p))
  } else if (draft) {
    edits = draft.edits
    deleted = draft.deleted
  }
  edits = edits.filter((f) => f.path !== path)
  deleted = deleted.filter((p) => p !== path)
  if (file && !sameFile(file, original.get(path))) {
    edits.push(file)
  }
  if (!file && original.has(path)) {
    deleted.push(path)
  }
  return edits.length || deleted.length
    ? { expectedVersion: draft ? draft.expectedVersion : base.version, edits, deleted }
    : null
}

export function rebaseReviewedFiles(
  current: WorkbenchPackage,
  previousDraft: WorkbenchFile[],
  selectedPaths: readonly string[]
): DraftChanges | null {
  const selected = new Set(selectedPaths)
  const live = new Map(current.files.map((file) => [file.path, file]))
  const present = new Set(previousDraft.map((file) => file.path))
  const edits = previousDraft.filter(
    (file) => selected.has(file.path) && !sameFile(file, live.get(file.path))
  )
  const deleted = current.files
    .map((file) => file.path)
    .filter((path) => selected.has(path) && !present.has(path))
  return edits.length || deleted.length
    ? { expectedVersion: current.version, edits, deleted }
    : null
}
