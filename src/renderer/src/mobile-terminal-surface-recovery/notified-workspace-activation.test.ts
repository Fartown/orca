import { afterEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { createWorktreeEventRuntime } from '@/app-shell/ipc-events/workspace-catalog/worktree-event-runtime'

const { callRuntimeRpc, activateAndRevealWorktree, activateAndRevealWorkspace } = vi.hoisted(
  () => ({
    callRuntimeRpc: vi.fn(),
    activateAndRevealWorktree: vi.fn(),
    activateAndRevealWorkspace: vi.fn()
  })
)
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc }))
vi.mock('@/lib/workspace/activation/worktree-activation', () => ({
  activateAndRevealWorktree,
  activateAndRevealWorkspace
}))

const initialState = useAppStore.getState()

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  useAppStore.setState(initialState, true)
  vi.clearAllMocks()
})

it('refreshes the folder catalog and dispatches a folder activation through the workspace entry', async () => {
  const folder = makeFolderWorkspace({ id: 'f1', projectGroupId: 'g1', folderPath: '/remote/f1' })
  useAppStore.setState({
    folderWorkspaces: [{ ...folder, folderPath: '/other/f1', executionHostId: 'runtime:host-b' }]
  })
  callRuntimeRpc.mockImplementation(async (target: unknown, method: string) => {
    expect(target).toEqual({ kind: 'environment', environmentId: 'host-a' })
    if (method === 'projectGroup.list') {
      return { groups: [] }
    }
    if (method === 'folderWorkspace.list') {
      return { folderWorkspaces: [folder] }
    }
    throw new Error(`Unexpected catalog RPC: ${method}`)
  })
  const unsubs: (() => void)[] = []
  const runtime = createWorktreeEventRuntime(unsubs, () => false)
  try {
    await runtime.activateNotifiedWorktree(
      {
        type: 'activateWorktree',
        repoId: 'folder-workspace:g1',
        worktreeId: 'folder:f1',
        navigation: 'all'
      },
      { allowRuntimeEnvironment: true, executionHostId: 'runtime:host-a' }
    )

    expect(useAppStore.getState().getKnownWorktreeById('folder:f1', 'runtime:host-a')?.path).toBe(
      '/remote/f1'
    )
    expect(useAppStore.getState().getKnownWorktreeById('folder:f1', 'runtime:host-b')?.path).toBe(
      '/other/f1'
    )
    expect(activateAndRevealWorkspace).toHaveBeenCalledWith(
      'folder:f1',
      expect.objectContaining({ executionHostId: 'runtime:host-a' })
    )
    expect(activateAndRevealWorktree).not.toHaveBeenCalled()
  } finally {
    unsubs.forEach((unsubscribe) => unsubscribe())
  }
})

it('resolves local IPC notifications only against their own catalog even with a selected runtime twin', async () => {
  const folder = makeFolderWorkspace({ id: 'f1', projectGroupId: 'g1' })
  const remoteTwin = { ...folder, executionHostId: 'runtime:paired' as const }
  let localRows = [folder]
  vi.stubGlobal('window', {
    api: {
      projectGroups: { list: async () => [] },
      folderWorkspaces: { list: async () => localRows }
    }
  })
  useAppStore.setState({
    folderWorkspaces: [remoteTwin],
    activeWorktreeId: 'folder:f1',
    activeWorkspaceExecutionHostId: 'runtime:paired'
  })
  const unsubs: (() => void)[] = []
  const runtime = createWorktreeEventRuntime(unsubs, () => false)
  const notify = () =>
    runtime.activateNotifiedWorktree(
      { type: 'activateWorktree', repoId: 'folder-workspace:g1', worktreeId: 'folder:f1' },
      { allowRuntimeEnvironment: false }
    )
  try {
    await notify()
    expect(activateAndRevealWorkspace).toHaveBeenCalledExactlyOnceWith(
      'folder:f1',
      expect.objectContaining({ executionHostId: 'local' })
    )
    activateAndRevealWorkspace.mockClear()
    localRows = []
    await notify()
    expect(activateAndRevealWorkspace).not.toHaveBeenCalled()
    const direct = { ...folder, connectionId: 'old-target' }
    localRows = [direct]
    await notify()
    expect(activateAndRevealWorkspace).not.toHaveBeenCalled()
    useAppStore.setState({
      sshConnectionStates: new Map([
        [
          'old-target',
          { status: 'connected', targetId: 'old-target', error: null, reconnectAttempt: 0 }
        ]
      ])
    })
    localRows = [folder, direct]
    await notify()
    expect(activateAndRevealWorkspace).not.toHaveBeenCalled()
    localRows = [direct]
    await notify()
    expect(activateAndRevealWorkspace).toHaveBeenCalledExactlyOnceWith(
      'folder:f1',
      expect.objectContaining({ executionHostId: 'ssh:old-target' })
    )
  } finally {
    unsubs.forEach((unsubscribe) => unsubscribe())
  }
})
