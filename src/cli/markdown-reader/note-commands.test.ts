import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { callMock, runtimeClientConstructorMock, serveOrcaAppMock, getDefaultUserDataPathMock } =
  vi.hoisted(() => ({
    callMock: vi.fn(),
    runtimeClientConstructorMock: vi.fn(),
    serveOrcaAppMock: vi.fn(),
    getDefaultUserDataPathMock: vi.fn(() => '/tmp/orca-user-data')
  }))

vi.mock('../runtime/client', async () => {
  const { createRuntimeClientModuleMock } =
    await import('../../fork-test-support/cli/index-test-harness.js')
  return createRuntimeClientModuleMock({
    callMock,
    runtimeClientConstructorMock,
    serveOrcaAppMock,
    getDefaultUserDataPathMock
  })
})

import { okFixture } from '../../fork-test-support/cli/runtime/fixtures/runtime-rpc-fixtures'
import { mergeWorktreeMetaForWrite } from '../../main/persistence/loading-store/worktree-metadata/worktree-meta-write-normalization'
import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import { WorktreeSet } from '../../shared/rpc-contract/workspaces/worktree-params'
import { main } from '../index'

const WORKSPACE = { id: 'repo::/work/site', repoId: 'repo', path: '/work/site', hostId: 'local' }
const note = (id: string, filePath = 'docs/plan.md'): DiffComment => ({
  id,
  worktreeId: WORKSPACE.id,
  filePath,
  source: 'markdown',
  lineNumber: 3,
  body: `Comment ${id}`,
  createdAt: 1,
  side: 'modified'
})

let notes: DiffComment[]
const output = vi.fn()
const errors = vi.fn()

/** A host that checks and merges writes with the real contract. */
async function host(method: string, params: unknown): Promise<unknown> {
  switch (method) {
    case 'worktree.list':
      return okFixture('list', { worktrees: [WORKSPACE] })
    case 'worktree.show':
      return okFixture('show', { worktree: { ...WORKSPACE, diffComments: notes } })
    case 'worktree.set': {
      const { noteThreadChanges } = WorktreeSet.parse(params)
      notes =
        mergeWorktreeMetaForWrite(mergeWorktreeMetaForWrite(undefined, { diffComments: notes }), {
          noteThreadChanges
        }).diffComments ?? []
      return okFixture('set', { worktree: { ...WORKSPACE, diffComments: notes } })
    }
    case 'terminal.list':
      return okFixture('terminals', { terminals: [{ handle: 'term_1', agentIdentity: 'codex' }] })
    case 'artifactShare.comments':
      return okFixture('comments', {
        host: { executionHostId: 'local', label: 'here' },
        comments: []
      })
    default:
      return okFixture('empty', { folderWorkspaces: [] })
  }
}

const run = (...argv: string[]): Promise<void> => main(['file', 'comments', ...argv], '/work/site')

beforeEach(() => {
  notes = [note('n1'), note('share-comment-Qx3vR0pL8sTy2KmA'), note('n3', 'other.md')]
  callMock.mockReset().mockImplementation(host)
  process.exitCode = 0
  vi.spyOn(console, 'log').mockImplementation(output.mockReset())
  vi.spyOn(console, 'error').mockImplementation(errors.mockReset())
  for (const name of ['ORCA_WORKSPACE_ID', 'ORCA_WORKTREE_ID', 'ORCA_AGENT_SESSION_ID']) {
    vi.stubEnv(name, '')
  }
  vi.stubEnv('ORCA_TERMINAL_HANDLE', 'term_1')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  process.exitCode = 0
})

it('replies, resolves with a reply, and lists both with the readers’ comments', async () => {
  await run('reply', 'n1', '--body', 'Shortened it.')
  await run('resolve', 'Qx3vR0pL8sTy2KmA', '--body', 'Fixed the date.')
  expect(errors.mock.calls).toEqual([])
  output.mockClear()
  await run('docs/plan.md', '--json')
  const { result } = JSON.parse(output.mock.calls[0][0])
  expect(result.comments).toEqual([])
  expect(result.workspaceComments).toEqual([
    {
      id: 'n1',
      source: 'orca',
      status: 'open',
      body: 'Comment n1',
      startLine: 3,
      endLine: 3,
      replies: [
        expect.objectContaining({ author: 'Codex', body: 'Shortened it.', id: expect.any(String) })
      ]
    },
    expect.objectContaining({
      id: 'share-comment-Qx3vR0pL8sTy2KmA',
      source: 'share-link',
      status: 'resolved',
      resolvedBy: 'Codex',
      replies: [expect.objectContaining({ author: 'Codex', body: 'Fixed the date.' })]
    })
  ])
})

it.each([
  [['reply'], 'Missing the comment ID'],
  [['resolve', '--json'], 'Missing the comment ID'],
  [['reply', 'n1'], 'Missing the reply text'],
  [['reply', 'elsewhere', '--body', 'Hi'], 'No comment elsewhere'],
  [['reply', 'n1', '--body', 'x'.repeat(5001)], 'the limit is 5000']
])('refuses %j and writes nothing', async (argv, message) => {
  await run(...argv)
  expect(process.exitCode).toBe(1)
  expect(JSON.stringify([...errors.mock.calls, ...output.mock.calls])).toContain(message)
  expect(callMock).not.toHaveBeenCalledWith('worktree.set', expect.anything())
})

it('says so when the host drops the reply', async () => {
  callMock.mockImplementation((method: string, params: unknown) =>
    host(method === 'worktree.set' ? 'worktree.show' : method, params)
  )
  await run('reply', 'n1', '--body', 'Lost')
  expect(process.exitCode).toBe(1)
  expect(JSON.stringify(errors.mock.calls)).toContain('Orca did not save this')
})
