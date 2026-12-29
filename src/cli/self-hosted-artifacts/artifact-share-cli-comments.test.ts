import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

vi.mock('../runtime/launch', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  serveOrcaApp: serveOrcaAppMock
}))

vi.mock('../runtime/profile/metadata', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDefaultUserDataPath: getDefaultUserDataPathMock
}))

import { main } from '../index'
import { okFixture } from '../../fork-test-support/cli/runtime/fixtures/runtime-rpc-fixtures'

const HOST = { executionHostId: 'local', label: 'mbp5' }
const ID_A = 'Qx3vR0pL8sTy2KmA'
const ID_B = 'Zz9vR0pL8sTy2KmB'

beforeEach(() => {
  callMock.mockReset()
  // Shared-worker files run without isolation, so an earlier file's exit code is still set.
  process.exitCode = 0
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.stubEnv('ORCA_WORKSPACE_ID', '')
  vi.stubEnv('ORCA_WORKTREE_ID', '')
  vi.stubEnv('ORCA_WORKSPACE_ROOT', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  process.exitCode = 0
})

describe('orca artifacts runtime routing', () => {
  it('uses the desktop runtime despite remote-selection environment fallbacks', async () => {
    vi.stubEnv('ORCA_ENVIRONMENT', 'remote-environment')
    vi.stubEnv('ORCA_PAIRING_CODE', 'remote-pairing-code')
    callMock.mockResolvedValue(
      okFixture('artifact-list', { status: 'ok', value: { artifacts: [] } })
    )
    runtimeClientConstructorMock.mockClear()

    await main(['artifacts', 'list', '--json'], '/folder-workspace')

    expect(process.exitCode).not.toBe(1)
    expect(runtimeClientConstructorMock).toHaveBeenCalledWith(null, null)
    expect(callMock).toHaveBeenCalledWith('artifactShare.list', {})
  })
})

describe('orca artifacts share --folder', () => {
  it('shares nothing when the running Orca is too old to keep to the folder', async () => {
    callMock.mockResolvedValue(
      okFixture('lookup', {
        host: HOST,
        file: { rootPath: '/work/site', relativePath: 'docs/plan.md' }
      })
    )

    await main(['artifacts', 'share', '--folder', 'docs/plan.md', '--json'], '/work/site')

    expect(process.exitCode).toBe(1)
    expect(callMock.mock.calls.map(([method]) => method)).toEqual(['artifactShare.lookup'])
  })
})

describe('orca artifacts comments', () => {
  it.each(['file comments', 'artifacts comments list'])(
    '%s reads from the computer holding the file',
    async (command) => {
      vi.stubEnv('ORCA_ENVIRONMENT', 'unrelated-environment')
      runtimeClientConstructorMock.mockClear()
      callMock.mockImplementation(async (method: string) =>
        method === 'artifactShare.comments'
          ? okFixture('comments', { host: HOST, comments: [] })
          : okFixture('catalog', { worktrees: [], folderWorkspaces: [] })
      )

      await main([...command.split(' '), 'docs/plan.md', '--json'], '/work/site')

      expect(runtimeClientConstructorMock).toHaveBeenCalledWith(null, null)

      expect(process.exitCode).not.toBe(1)
      expect(callMock).toHaveBeenCalledWith('artifactShare.comments', {
        executionHostId: 'local',
        sourcePath: resolve('/work/site', 'docs/plan.md')
      })
    }
  )

  it('deletes the listed ids, or every comment with --all, but never both or neither', async () => {
    callMock.mockResolvedValue(
      okFixture('delete', { host: HOST, deletedComments: 2, removedNotes: 1 })
    )

    await main(['artifacts', 'comments', 'delete', 'plan.md', ID_A, ID_B], '/work/site')
    expect(callMock).toHaveBeenLastCalledWith('artifactShare.deleteComments', {
      executionHostId: 'local',
      sourcePath: resolve('/work/site', 'plan.md'),
      commentIds: [ID_A, ID_B]
    })

    await main(['artifacts', 'comments', 'rm', 'plan.md', '--all'], '/work/site')
    expect(callMock).toHaveBeenLastCalledWith('artifactShare.deleteComments', {
      executionHostId: 'local',
      sourcePath: resolve('/work/site', 'plan.md'),
      all: true
    })

    callMock.mockClear()
    await main(['artifacts', 'comments', 'delete', 'plan.md'], '/work/site')
    await main(['artifacts', 'comments', 'delete', 'plan.md', ID_A, '--all'], '/work/site')
    expect(callMock).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })
})
