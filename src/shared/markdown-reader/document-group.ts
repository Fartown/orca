/** A group is what is read together: more than this is several of them. */
export const DOCUMENT_GROUP_LIMIT = 30

export function parentFolder(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

export const isInFolder = (path: string, folder: string): boolean =>
  folder === '' || path.startsWith(`${folder}/`)

/** The folder around `current` that has what it is read with: its own, or the largest one above that is still small. */
export function documentGroup(paths: readonly string[], current: string): string {
  const totals = new Map<string, number>()
  const direct = new Set<string>()
  for (const path of paths) {
    let folder = parentFolder(path)
    direct.add(folder)
    for (;;) {
      totals.set(folder, (totals.get(folder) ?? 0) + 1)
      if (folder === '') {
        break
      }
      folder = parentFolder(folder)
    }
  }
  let folder = parentFolder(current)
  let group = folder
  while (folder !== '') {
    folder = parentFolder(folder)
    if ((totals.get(folder) ?? 0) > DOCUMENT_GROUP_LIMIT) {
      break
    }
    // One that only holds folders is on the way to the next, not a group of its own.
    if (direct.has(folder)) {
      group = folder
    }
  }
  return group
}

/** What a shared page may name: the group, or only the document's own folder when that holds several groups. */
export function sharedDocumentGroup(
  paths: readonly string[],
  current: string
): { folder: string; paths: string[] } {
  const folder = documentGroup(paths, current)
  const inside = paths.filter((path) => isInFolder(path, folder))
  return {
    folder,
    paths:
      inside.length > DOCUMENT_GROUP_LIMIT
        ? inside.filter((path) => parentFolder(path) === folder)
        : inside
  }
}
