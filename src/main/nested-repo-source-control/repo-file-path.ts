/**
 * A repository-relative file path safe to hand to Git or to join onto a repository root: no
 * absolute path, no drive letter, no traversal, no `.git` segment and no option-like leading dash.
 */
export function assertRepoRelativeFilePath(filePath: string): string {
  const normalized = filePath.replaceAll('\\', '/').replace(/^\.\//, '')
  const segments = normalized.split('/')
  if (
    !normalized ||
    normalized.startsWith('/') ||
    normalized.startsWith('-') ||
    segments.some(
      (segment) =>
        segment === '' ||
        segment === '.' ||
        segment === '..' ||
        segment === '.git' ||
        /^[A-Za-z]:$/.test(segment)
    )
  ) {
    throw new Error('Invalid file path')
  }
  return normalized
}

/** A commit object id, the only revision form a branch file diff accepts. */
export function assertCommitOid(oid: string): string {
  if (!/^[0-9a-f]{40,64}$/i.test(oid)) {
    throw new Error('Invalid commit oid')
  }
  return oid
}
