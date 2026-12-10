type FolderWorkspaceReadStore = {
  updateFolderWorkspace?: (folderWorkspaceId: string, updates: { isUnread: boolean }) => unknown
}

/** Mobile/web activation bypasses renderer selection, so main clears a folder workspace's unread mark. */
export function acknowledgeFolderWorkspaceRead(
  host: { notifyFolderWorkspaceChanged(): void },
  store: FolderWorkspaceReadStore | null | undefined,
  folder: { id: string; isUnread?: boolean } | false | null | undefined
): void {
  if (folder && folder.isUnread && store?.updateFolderWorkspace) {
    store.updateFolderWorkspace(folder.id, { isUnread: false })
    host.notifyFolderWorkspaceChanged()
  }
}
