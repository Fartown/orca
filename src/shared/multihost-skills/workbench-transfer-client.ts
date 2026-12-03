import type { WorkbenchRequest, WorkbenchResults } from './workbench-contract'
import type { WorkbenchWireParams } from './workbench-rpc'
import {
  WORKBENCH_CHUNK_CHARS,
  WORKBENCH_TRANSFER_CHARS,
  packWorkbenchValue,
  unpackWorkbenchValue,
  type WorkbenchTransferPage
} from './workbench-transfer'

export async function callPagedWorkbench<T extends WorkbenchRequest>(
  request: T,
  workspaceId: string | undefined,
  rpc: <R>(params: WorkbenchWireParams) => Promise<R>
): Promise<WorkbenchResults[T['action']]> {
  const packet = request.action === 'apply' ? packWorkbenchValue(request) : ''
  let transferId: string | undefined
  try {
    let page: WorkbenchTransferPage
    if (packet.length > WORKBENCH_CHUNK_CHARS) {
      const opened = await rpc<{ transferId: string }>({
        transfer: 'begin',
        workspaceId,
        length: packet.length
      })
      transferId = opened.transferId
      for (let offset = 0; offset < packet.length; offset += WORKBENCH_CHUNK_CHARS) {
        await rpc({
          transfer: 'append',
          transferId,
          offset,
          chunk: packet.slice(offset, offset + WORKBENCH_CHUNK_CHARS)
        })
      }
      page = await rpc({ transfer: 'apply', transferId })
    } else {
      page = await rpc({ request, workspaceId, paged: true })
    }
    transferId = page.transferId
    const parts: string[] = []
    let offset = 0
    const length = page.length
    if (!Number.isSafeInteger(length) || length < 1 || length > WORKBENCH_TRANSFER_CHARS) {
      throw new Error('Invalid Skills response size.')
    }
    while (true) {
      if (
        page.length !== length ||
        page.transferId !== transferId ||
        page.chunk.length !== Math.min(WORKBENCH_CHUNK_CHARS, length - offset)
      ) {
        throw new Error('Incomplete Skills response.')
      }
      parts.push(page.chunk)
      offset += page.chunk.length
      if (offset === length) {
        return unpackWorkbenchValue<WorkbenchResults[T['action']]>(parts.join(''))
      }
      if (!transferId) {
        throw new Error('Missing Skills transfer.')
      }
      page = await rpc({ transfer: 'read', transferId, offset })
    }
  } finally {
    if (transferId) {
      // An unavailable host expires its slot without waking or reconnecting it.
      await rpc({ transfer: 'release', transferId }).catch(() => undefined)
    }
  }
}
