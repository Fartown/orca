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
      file: 'docs/plan.md',
      source: 'orca',
      status: 'unresolved',
      body: 'Comment n1',
      startLine: 3,
      endLine: 3,
      lines: 'not-checked',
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

it('lists by status, on one file or all, with the lines the host finds', async () => {
  await run('resolve', 'n1')
  callMock.mockImplementation(async (method: string, params: { places?: unknown[] }) =>
    method === 'artifactShare.comments'
      ? okFixture('comments', {
          host: { executionHostId: 'local', label: 'here' },
          comments: [
            { id: 'Qx3vR0pL8sTy2KmA', body: 'a', startLine: 3, endLine: 3, createdAt: '' },
            {
              id: 'Zz9vR0pL8sTy2KmB',
              body: 'b',
              startLine: 4,
              endLine: 4,
              createdAt: '',
              resolvedAt: 'x'
            }
          ],
          noteLines: params.places?.map(() => ({ startLine: 8, endLine: 9, isFound: true }))
        })
      : host(method, params)
  )
  const listed = async (...argv: string[]): Promise<Record<string, Record<string, unknown>[]>> => {
    output.mockClear()
    await run(...argv, '--json')
    return JSON.parse(output.mock.calls[0][0]).result
  }
  const unresolved = await listed('--status', 'unresolved')
  expect(unresolved.workspaceComments.map(({ id, file }) => [id, file])).toEqual([
    ['share-comment-Qx3vR0pL8sTy2KmA', 'docs/plan.md'],
    ['n3', 'other.md']
  ])
  expect(unresolved.workspaceComments[0]).toMatchObject({
    startLine: 8,
    endLine: 9,
    lines: 'current'
  })
  const resolved = await listed('docs/plan.md', '--status', 'resolved')
  expect(resolved.workspaceComments.map(({ id }) => id)).toEqual(['n1'])
  expect(resolved.comments.map(({ id }) => id)).toEqual(['Zz9vR0pL8sTy2KmB'])
  const all = await listed('docs/plan.md')
  expect(all.comments.map(({ workspaceCommentId }) => workspaceCommentId)).toEqual([
    'share-comment-Qx3vR0pL8sTy2KmA',
    undefined
  ])

  await run('reopen', 'n1', '--body', 'Not yet.')
  expect(notes[0]).toMatchObject({ id: 'n1', replies: [{ body: 'Not yet.' }] })
  expect(notes[0].resolved).toBeUndefined()
})

it.each([
  [['--status', 'done'], 'Unknown status done'],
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
