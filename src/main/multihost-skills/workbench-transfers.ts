import {
  ChunkedUploadRegistry,
  nextChunkedUploadLength
} from '../native-chat/agent-session-attachments/chunked-upload-registry'
import type { RpcContext } from '../runtime/rpc/core'
import {
  WORKBENCH_CHUNK_CHARS,
  type WorkbenchTransferPage,
  packWorkbenchValue
} from '../../shared/multihost-skills/workbench-transfer'

type Upload = {
  chunks: string[]
  expectedLength: number
  receivedLength: number
  workspaceId?: string
  expectedWorkspacePath?: string
}
type Session = { owner: string; access: 'read' | 'write'; upload?: Upload; packet?: string }

type TransferContext = Pick<RpcContext, 'caller' | 'pairedDeviceId'> & { runtime: object }
const registries = new WeakMap<object, ChunkedUploadRegistry<Session>>()
export function workbenchTransfers(ctx: TransferContext, access: Session['access']) {
  const caller = ctx.caller
  const owner =
    ctx.pairedDeviceId ?? (caller?.kind === 'paired-device' ? caller.deviceId : caller?.kind)
  if (!owner) {
    throw new Error('Skills transfer requires an authenticated runtime caller.')
  }
  let registry = registries.get(ctx.runtime)
  if (!registry) {
    registry = new ChunkedUploadRegistry<Session>({
      maxConcurrent: 4,
      ttlMs: 120_000,
      tooManyMessage: 'Too many active Skills transfers.',
      notFoundMessage: 'The Skills transfer has expired.'
    })
    registries.set(ctx.runtime, registry)
  }
  const sessions = registry
  function create(session: Session): string {
    const { uploadId } = sessions.createWorking(() => session)
    // In-memory transfers do no staging I/O, so the idle expiry starts at once.
    sessions.settle(uploadId, 'idle')
    return uploadId
  }
  function get(id: string) {
    const session = sessions.require(id)
    if (session.owner !== owner || session.access !== access) {
      throw new Error('The Skills transfer belongs to another caller or permission.')
    }
    // Each authorized in-memory transfer operation restarts the idle expiry.
    sessions.begin(id)
    sessions.settle(id, 'idle')
    return session
  }
  function page(id: string, offset: number): WorkbenchTransferPage {
    const packet = get(id).packet
    if (packet === undefined || offset >= packet.length) {
      throw new Error('Invalid Skills transfer offset.')
    }
    return {
      chunk: packet.slice(offset, offset + WORKBENCH_CHUNK_CHARS),
      length: packet.length,
      transferId: id
    }
  }
  return {
    reserve: (upload?: Upload) => create({ owner, access, upload }),
    release: (id: string) => {
      get(id)
      sessions.delete(id)
    },
    append(id: string, offset: number, chunk: string) {
      const upload = get(id).upload
      if (
        !upload ||
        chunk.length !== Math.min(WORKBENCH_CHUNK_CHARS, upload.expectedLength - offset)
      ) {
        throw new Error('Invalid Skills upload chunk.')
      }
      upload.receivedLength = nextChunkedUploadLength(upload, offset, chunk.length, {
        outOfOrder: 'Out of order Skills upload.',
        exceeded: 'Skills upload exceeds its announced size.'
      })
      upload.chunks.push(chunk)
    },
    take(id: string) {
      const session = get(id)
      const upload = session.upload
      if (!upload || upload.expectedLength !== upload.receivedLength) {
        throw new Error('Incomplete Skills upload.')
      }
      session.upload = undefined
      return {
        workspaceId: upload.workspaceId,
        expectedWorkspacePath: upload.expectedWorkspacePath,
        packet: upload.chunks.join('')
      }
    },
    result(id: string | undefined, result: unknown): WorkbenchTransferPage {
      const packet = packWorkbenchValue(result)
      if (packet.length <= WORKBENCH_CHUNK_CHARS) {
        if (id) {
          sessions.delete(id)
        }
        return { chunk: packet, length: packet.length }
      }
      const transferId = id ?? create({ owner, access })
      get(transferId).packet = packet
      return page(transferId, 0)
    },
    page
  }
}
