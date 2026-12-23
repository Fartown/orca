import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import {
  closeTrackedTopologyStores,
  openTopologyStore,
  reopenTopologyStore
} from '../persistence/terminal-topology/testing/terminal-topology-profile-fixture'
import { OrcaRuntimeService } from '../runtime/orca-runtime'

it('retires only a clean editor when a draft arrives during the window round trip', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-editor-close-'))
  try {
    const store = await openTopologyStore(dir)
    store.addRepo({
      id: 'repo',
      path: dir,
      displayName: 'repo',
      badgeColor: 'blue',
      addedAt: 1,
      kind: 'folder'
    })
    const workspace = `repo::${dir}`
    const runtime = new OrcaRuntimeService(store)
    runtime.attachWindow(1)
    await runtime.syncWindowGraph(1, { tabs: [], leaves: [] })
    for (const name of ['keep.md', 'report.md']) {
      const filePath = join(dir, name)
      await runtime.applyLayoutCommand({
        type: 'openEditorTab',
        workspace,
        tabId: name,
        fileId: filePath,
        contentType: 'editor',
        file: { filePath, relativePath: name, language: 'markdown' }
      })
    }
    const groups = () => store.getWorkspaceSession().tabGroups?.[workspace] ?? []
    await runtime.applyLayoutCommand({
      type: 'splitGroup',
      workspace,
      tabId: 'report.md',
      besideGroupId: groups()[0]!.id,
      direction: 'right'
    })
    expect(groups().map((group) => group.tabOrder)).toEqual([['keep.md'], ['report.md']])
    runtime.setNotifier({
      worktreesChanged: vi.fn(),
      reposChanged: vi.fn(),
      activateWorktree: vi.fn(),
      createTerminal: vi.fn(),
      splitTerminal: vi.fn(),
      renameTerminal: vi.fn(),
      focusTerminal: vi.fn(),
      closeTerminal: vi.fn(),
      terminalFitOverrideChanged: vi.fn(),
      terminalDriverChanged: vi.fn(),
      closeSessionTab: (id) => {
        if (id === 'keep.md') {
          const session = store.getWorkspaceSession()
          const files = session.openFilesByWorktree![workspace]!
          store.setWorkspaceSession({
            ...session,
            openFilesByWorktree: {
              [workspace]: files.map((file) =>
                file.relativePath === id ? { ...file, dirtyDraftContent: 'unsaved' } : file
              )
            }
          })
        }
        throw new Error('session_tab_not_found')
      }
    })
    try {
      const close = (id: string) =>
        runtime.closeMobileSessionTab(`id:${workspace}`, id, { reason: 'user', person: 'owner' })
      await expect(close('keep.md')).rejects.toThrow('session_tab_not_found')
      await close('report.md')
    } finally {
      runtime.setNotifier(null)
    }
    const saved = (await reopenTopologyStore(store, dir)).getWorkspaceSession()
    expect(saved.tabGroups?.[workspace]?.map((group) => group.tabOrder)).toEqual([['keep.md']])
    expect(saved.tabGroupLayouts?.[workspace]?.type).toBe('leaf')
    expect(saved.openFilesByWorktree?.[workspace]).toMatchObject([
      { relativePath: 'keep.md', dirtyDraftContent: 'unsaved' }
    ])
  } finally {
    await closeTrackedTopologyStores()
    rmSync(dir, { recursive: true, force: true })
  }
})
