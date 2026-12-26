/** One address serves several workspaces, in which files may have the same name; the first part tells them apart. */
export const shareKey = (relativePath: string): string =>
  `${window.location.pathname.split('/')[1] ?? ''}/${relativePath}`
