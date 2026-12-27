import type { RuntimeMobileSessionTabsSnapshot } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeMobileSessionSnapshotTab } from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import { paneLayoutEditIsNoOp, type HeadlessPaneLayoutEdit } from './headless-pane-layout-edit'

export type PublishedHeadlessTabsHost = {
  getSnapshot(worktreeId: string): RuntimeMobileSessionTabsSnapshot | undefined
  publish(worktreeId: string, snapshot: RuntimeMobileSessionTabsSnapshot): void
  hasAuthoritativeWindow(): boolean
}

function topLevelTabId(tab: RuntimeMobileSessionSnapshotTab): string {
  return tab.type === 'terminal' ? tab.parentTabId : tab.id
}

/** Tab edits shown to clients at once, in the snapshot they already hold. */
export class PublishedHeadlessTabs {
  constructor(private readonly host: PublishedHeadlessTabsHost) {}

  setProps(
    worktreeId: string,
    tabId: string,
    props: {
      title?: string
      customTitle?: string | null
      color?: string | null
      isPinned?: boolean
      viewMode?: 'terminal' | 'chat'
    }
  ): void {
    const snapshot = this.host.getSnapshot(worktreeId)
    if (!snapshot) {
      return
    }
    let changed = false
    const tabs = snapshot.tabs.map((tab) => {
      if (topLevelTabId(tab) !== tabId) {
        return tab
      }
      changed = true
      return {
        ...tab,
        ...(props.title !== undefined ? { title: props.title } : {}),
        ...(props.customTitle !== undefined && tab.type === 'terminal'
          ? { customTitle: props.customTitle }
          : {}),
        ...(props.color !== undefined ? { color: props.color } : {}),
        ...(props.isPinned !== undefined ? { isPinned: props.isPinned } : {}),
        ...(props.viewMode !== undefined ? { viewMode: props.viewMode } : {})
      }
    })
    if (!changed) {
      return
    }
    const nextSnapshot: RuntimeMobileSessionTabsSnapshot = {
      ...snapshot,
      // Why: the epoch names the publisher generation; a headless content edit
      // bumps the version, minting a fresh publisher fences live renderer frames.
      publicationEpoch: snapshot.publicationEpoch,
      snapshotVersion: snapshot.snapshotVersion + 1,
      tabs
    }
    this.host.publish(worktreeId, nextSnapshot)
  }

  setPaneLayout(worktreeId: string, args: HeadlessPaneLayoutEdit): void {
    const snapshot = this.host.getSnapshot(worktreeId)
    if (!snapshot) {
      return
    }
    let changed = false
    const tabs = snapshot.tabs.map((tab) => {
      if (
        tab.type !== 'terminal' ||
        tab.parentTabId !== args.tabId ||
        !tab.parentLayout ||
        paneLayoutEditIsNoOp(tab.parentLayout, args)
      ) {
        return tab
      }
      changed = true
      return {
        ...tab,
        parentLayout: {
          ...tab.parentLayout,
          root: args.root ?? tab.parentLayout.root,
          expandedLeafId: args.expandedLeafId,
          ...(args.chatLeafId !== undefined ? { chatLeafId: args.chatLeafId ?? undefined } : {}),
          ...(args.titlesByLeafId ? { titlesByLeafId: args.titlesByLeafId } : {})
        }
      }
    })
    if (!changed) {
      return
    }
    this.host.publish(worktreeId, {
      ...snapshot,
      // Why: the epoch names the publisher generation; a headless content edit
      // bumps the version, minting a fresh publisher fences live renderer frames.
      publicationEpoch: snapshot.publicationEpoch,
      snapshotVersion: snapshot.snapshotVersion + 1,
      tabs
    })
  }
}
