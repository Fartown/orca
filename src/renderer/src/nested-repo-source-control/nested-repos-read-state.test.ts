import { describe, expect, it } from 'vitest'
import type { WorkspaceNestedReposStatus } from '../../../shared/nested-repo-source-control/types'
import {
  classifyNestedReposFailure,
  nestedReposReadKey,
  nestedReposStateForKey,
  type NestedReposReadState
} from './nested-repos-read-state'

const status: WorkspaceNestedReposStatus = {
  snapshot: { workspaceRoot: '/work/a', repositories: [], totalChangedFiles: 0, scannedAt: 1 },
  incomplete: null
}

describe('nested repositories read state', () => {
  it('names an explicit unknown-method refusal as a host too old to serve the read', () => {
    expect(classifyNestedReposFailure({ code: 'method_not_found' })).toEqual({
      kind: 'outdated-host'
    })
    expect(classifyNestedReposFailure({ code: -32601 })).toEqual({ kind: 'outdated-host' })
    expect(
      classifyNestedReposFailure({
        code: 'forbidden',
        message:
          "Method 'nestedRepos.workspaceStatus' is not served by this computer, so it is not relayed"
      })
    ).toEqual({ kind: 'outdated-host' })
  })

  it('keeps the host own reason for every other failure', () => {
    expect(classifyNestedReposFailure(new Error('git status failed'))).toEqual({
      kind: 'failed',
      reason: 'git status failed'
    })
    expect(classifyNestedReposFailure('timed out')).toEqual({ kind: 'failed', reason: 'timed out' })
    expect(classifyNestedReposFailure({ code: 'forbidden', message: 'Access denied' })).toEqual({
      kind: 'failed',
      reason: '[object Object]'
    })
  })

  it('keys a read by its host and workspace', () => {
    const local = nestedReposReadKey({ kind: 'local' }, '/work/a')
    const paired = nestedReposReadKey({ kind: 'environment', environmentId: 'env-1' }, '/work/a')

    expect(local).not.toBe(paired)
    expect(nestedReposReadKey({ kind: 'local' }, '/work/b')).not.toBe(local)
    expect(nestedReposReadKey(null, '/work/a')).toBe('none')
  })

  it('drops the status and failure of another host or workspace', () => {
    const key = nestedReposReadKey({ kind: 'local' }, '/work/a')
    const otherKey = nestedReposReadKey({ kind: 'local' }, '/work/b')
    const read: NestedReposReadState = {
      key,
      status,
      failure: { kind: 'failed', reason: 'git status failed' }
    }

    expect(nestedReposStateForKey(read, key)).toBe(read)
    expect(nestedReposStateForKey(read, otherKey)).toEqual({
      key: otherKey,
      status: null,
      failure: null
    })
  })
})
