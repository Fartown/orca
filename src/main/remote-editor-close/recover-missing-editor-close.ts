import type {
  RuntimeMobileSessionFileTab,
  RuntimeMobileSessionMarkdownTab
} from '../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import { SESSION_TAB_NOT_FOUND_ERROR } from '../../shared/workspace-layout/client-views/session-tab-close'
import { editorTabShowsFile } from '../../shared/workspace-layout/editor-tabs/workspace-layout-editor-tab-file'
import type { LayoutApplyReply } from '../../shared/workspace-layout/workspace-layout-command-types'
import type { WorkspaceSessionState } from '../../shared/workspace-session/workspace-session-state-types'
import type {
  RuntimeLayoutApplyRun,
  WindowLayoutCommand
} from '../runtime/terminal/layout/runtime-layout-apply'

const PINNED = 'tab_pinned'

type EditorRow = RuntimeMobileSessionFileTab | RuntimeMobileSessionMarkdownTab

function holdsCleanEditor(
  session: WorkspaceSessionState,
  workspace: string,
  row: EditorRow
): boolean {
  const tab = session.unifiedTabs?.[workspace]?.find((candidate) => candidate.id === row.id)
  if (tab?.contentType !== 'editor' || tab.worktreeId !== workspace) {
    return false
  }
  const matches = session.openFilesByWorktree?.[workspace]?.filter((file) =>
    editorTabShowsFile(tab.entityId, file, workspace)
  )
  const file = matches?.[0]
  return (
    matches?.length === 1 &&
    !!file &&
    file.filePath === row.filePath &&
    file.worktreeId === workspace &&
    !file.runtimeEnvironmentId &&
    !file.mirroredFromRuntimeSession &&
    !file.isUntitled &&
    file.dirtyDraftContent === undefined
  )
}

export async function recoverMissingEditorClose(
  host: {
    applyLayoutCommand(
      command: WindowLayoutCommand,
      run: RuntimeLayoutApplyRun
    ): Promise<LayoutApplyReply>
  },
  workspace: string,
  row: EditorRow,
  error: unknown
): Promise<boolean> {
  if (!(error instanceof Error) || error.message !== SESSION_TAB_NOT_FOUND_ERROR) {
    return false
  }
  // Main's own fallback closes a tab the window lacks even when it is pinned, so say why it stays.
  if (row.isPinned) {
    throw new Error(PINNED)
  }
  if (
    row.isDirty !== false ||
    row.hostRuntimeEnvironmentId ||
    (row.type === 'markdown' ? row.mode !== 'edit' || row.isUntitled : row.mode === 'diff')
  ) {
    return false
  }
  // A window can lack a main-owned tab. Recheck every holder inside the write, after the window round trip.
  const reply = await host.applyLayoutCommand(
    { type: 'closeTabs', workspace, tabIds: [row.id], refusePinned: true },
    {
      admit: (partitions) =>
        !!partitions?.length &&
        partitions.every((session) => holdsCleanEditor(session, workspace, row))
    }
  )
  if (reply.ok && reply.result.refused?.some(({ code }) => code === PINNED)) {
    throw new Error(PINNED)
  }
  return reply.ok && reply.result.closed?.includes(row.id) === true
}
