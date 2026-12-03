/** Six JSON bytes per UTF-16 code unit still fit the sealed request frame. */
export const WORKBENCH_CHUNK_CHARS = 112 * 1024
// A 32 MiB binary package expands by 4/3; leave room for 512 escaped paths and metadata.
export const WORKBENCH_TRANSFER_CHARS = 48 * 1024 * 1024

export type WorkbenchTransferPage = {
  chunk: string
  length: number
  transferId?: string
}

/** Put file bodies after a single JSON header so control characters do not inflate a legal package sixfold. */
export function packWorkbenchValue(value: unknown): string {
  const bodies: string[] = []
  const header = JSON.stringify(value, (key, field: unknown) => {
    if (key === 'content' && typeof field === 'string') {
      bodies.push(field)
      return field.length
    }
    return field
  })
  const packet = [header, ...bodies].join('\n')
  if (packet.length > WORKBENCH_TRANSFER_CHARS) {
    throw new Error('Skills transfer exceeds the package limit.')
  }
  return packet
}

export function unpackWorkbenchValue<T>(packet: string): T {
  const newline = packet.indexOf('\n')
  const header = newline === -1 ? packet : packet.slice(0, newline)
  let offset = header.length
  const value: T = JSON.parse(header, (key, field: unknown) => {
    if (key !== 'content') {
      return field
    }
    if (
      typeof field !== 'number' ||
      !Number.isSafeInteger(field) ||
      field < 0 ||
      packet[offset] !== '\n' ||
      offset + 1 + field > packet.length
    ) {
      throw new Error('Incomplete Skills transfer.')
    }
    offset++
    const content = packet.slice(offset, offset + field)
    offset += field
    return content
  })
  if (offset !== packet.length) {
    throw new Error('Unexpected trailing Skills content.')
  }
  return value
}
