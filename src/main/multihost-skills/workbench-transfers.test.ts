import { expect, it } from 'vitest'
import { workbenchTransfers } from './workbench-transfers'
import {
  WORKBENCH_CHUNK_CHARS,
  packWorkbenchValue,
  unpackWorkbenchValue
} from '../../shared/multihost-skills/workbench-transfer'
import { PAIRED_REQUEST_PARAMS_MAX_BYTES } from '../../shared/remote-runtime/paired-request-budget'

it('keeps staged writes ordered, complete, single-use and bound to the authenticated device and permission', () => {
  const runtime = {}
  const context = { runtime, pairedDeviceId: 'desktop-a' }
  const writer = workbenchTransfers(context, 'write')
  const reader = workbenchTransfers(context, 'read')
  const peer = workbenchTransfers({ runtime, pairedDeviceId: 'desktop-b' }, 'write')
  const prefix = 'a'.repeat(WORKBENCH_CHUNK_CHARS)
  const id = writer.reserve({
    chunks: [],
    expectedLength: prefix.length + 1,
    receivedLength: 0,
    workspaceId: 'project-a'
  })
  try {
    expect(() => reader.release(id)).toThrow(/another caller or permission/)
    expect(() => peer.append(id, 0, prefix)).toThrow(/another caller or permission/)
    expect(() => writer.append(id, prefix.length, 'b')).toThrow(/Out of order/)
    writer.append(id, 0, prefix)
    expect(() => writer.take(id)).toThrow(/Incomplete/)
    writer.append(id, prefix.length, 'b')
    expect(writer.take(id)).toEqual({ workspaceId: 'project-a', packet: `${prefix}b` })
    expect(() => writer.take(id)).toThrow(/Incomplete/)
  } finally {
    writer.release(id)
  }
})

it('round-trips escaped text and binary data within the paired request frame budget', () => {
  const content = `${'\u0001'.repeat(190_000)}\uFEFF\r\n😀`
  const files = [
    { path: 'SKILL.md', encoding: 'utf8', executable: false, content },
    { path: 'icon.bin', encoding: 'base64', executable: true, content: 'AP8=' }
  ]
  const original = { name: 'skill', version: null, files }
  const packet = packWorkbenchValue(original)
  expect(Buffer.byteLength(JSON.stringify(original))).toBeGreaterThan(
    PAIRED_REQUEST_PARAMS_MAX_BYTES
  )
  for (let offset = 0; offset < packet.length; offset += WORKBENCH_CHUNK_CHARS) {
    const params = {
      transfer: 'append',
      transferId: '4e410ea2-8f09-4f35-b2bd-ea1ca9b7dde2',
      offset,
      chunk: packet.slice(offset, offset + WORKBENCH_CHUNK_CHARS)
    }
    expect(Buffer.byteLength(JSON.stringify(params))).toBeLessThan(PAIRED_REQUEST_PARAMS_MAX_BYTES)
  }
  expect(unpackWorkbenchValue(packet)).toEqual(original)
  expect(() => unpackWorkbenchValue(packet.slice(0, -1))).toThrow(/Incomplete/)
})
