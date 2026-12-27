import { describe, expect, it } from 'vitest'
import type { MobileFilePreviewRpcSender } from '../preview/mobile-file-preview-operations'
import { loadMarkdownPreviewImage } from './mobile-markdown-image-source'

const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>'

// A host that serves one small SVG from the workspace and records each read.
function svgHost() {
  const reads: { method: string; params: unknown }[] = []
  const client: MobileFilePreviewRpcSender = {
    sendRequest: async (method, params) => {
      reads.push({ method, params })
      return method === 'files.read'
        ? { id: 'r', ok: true, result: { content: svg, truncated: false, byteLength: svg.length } }
        : { id: 'x', ok: false, error: { code: 'not_found', message: 'missing' } }
    }
  }
  return { client, reads }
}

describe('loadMarkdownPreviewImage', () => {
  // GitHub reads a path that starts with one slash from the repository root.
  it.each([
    ['logo.svg', 'docs/logo.svg'],
    ['/assets/logo.svg', 'assets/logo.svg'],
    ['/assets/100%/hash%23literal.svg#L1', 'assets/100%/hash#literal.svg']
  ])('reads %s from %s', async (href, relativePath) => {
    const host = svgHost()
    const image = await loadMarkdownPreviewImage(host.client, 'wt', 'docs/guide.md', href)
    expect(image.startsWith('data:image/svg+xml')).toBe(true)
    expect(host.reads[0]).toMatchObject({ method: 'files.read', params: { relativePath } })
  })

  // Not workspace files: for one on its disk, the host's own image read answers or refuses.
  it.each([
    '/../logo.svg',
    '//server/share/logo.svg',
    'file:///assets/logo.svg',
    'file:assets/logo.svg',
    'sandbox:/assets/logo.svg'
  ])('reads no workspace file for %s', async (href) => {
    const host = svgHost()
    await expect(
      loadMarkdownPreviewImage(host.client, 'wt', 'docs/guide.md', href)
    ).rejects.toThrow()
    expect(host.reads.filter(({ method }) => method === 'files.read')).toEqual([])
  })

  it('asks the host nothing for a path above the repository root', async () => {
    const host = svgHost()
    await expect(
      loadMarkdownPreviewImage(host.client, 'wt', 'docs/guide.md', '/../logo.svg')
    ).rejects.toThrow()
    expect(host.reads).toEqual([])
  })
})
