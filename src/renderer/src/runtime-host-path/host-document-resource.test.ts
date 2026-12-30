import { beforeEach, expect, it, vi } from 'vitest'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { readHostDocumentResource } from './host-document-resource'

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: vi.fn() }))

const call = vi.mocked(callRuntimeRpc)
const PIXEL = { content: 'aW1n', isBinary: true, isImage: true, mimeType: 'image/png' }

const read = (absolutePath: string) =>
  readHostDocumentResource({
    target: { kind: 'environment', environmentId: 'host' },
    worktreeId: 'clicked',
    documentPath: '/data/reports/today/report.md',
    absolutePath,
    expectedEnvironmentPairingRevision: 1
  })

const hostAnswers = (resolution: object): void => {
  call.mockResolvedValueOnce({
    worktree: 'clicked',
    exists: true,
    isDirectory: false,
    ...resolution
  })
  call.mockResolvedValueOnce(PIXEL)
}

const granted = (absolutePath: string): object => ({
  relativePath: null,
  absolutePath,
  openTarget: { kind: 'absolute-file', provider: 'local', absolutePath, grantId: 'grant' }
})

beforeEach(() => call.mockReset())

it('reads files beside the document and files of any workspace the host holds', async () => {
  hostAnswers(granted('/data/reports/today/shots/a.png'))
  await expect(read('/data/reports/today/shots/a.png')).resolves.toEqual(PIXEL)

  hostAnswers({ worktree: 'other', relativePath: 'docs/b.png', absolutePath: '/repo/docs/b.png' })
  await expect(read('/repo/docs/b.png')).resolves.toEqual(PIXEL)
  expect(call.mock.lastCall?.[2]).toMatchObject({
    worktree: 'id:other',
    relativePath: 'docs/b.png'
  })
})

// An opened document loads these unasked, so it must not choose what is read from the rest of the host.
it('reads nothing else on the host, by path, symlink or network share', async () => {
  hostAnswers(granted('/home/me/.ssh/key.png'))
  await expect(read('/home/me/.ssh/key.png')).rejects.toThrow("outside its document's folder")
  expect(call.mock.lastCall?.[2]).toMatchObject({ existenceOnly: true })

  call.mockReset()
  hostAnswers(granted('/home/me/.ssh/id_ed25519'))
  await expect(read('/data/reports/today/link.png')).rejects.toThrow(
    "outside its document's folder"
  )
  expect(call).toHaveBeenCalledTimes(1)

  call.mockReset()
  await expect(read('\\\\evil\\share\\a.png')).rejects.toThrow("outside its document's folder")
  expect(call).not.toHaveBeenCalled()
})
