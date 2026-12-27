import { describe, expect, it } from 'vitest'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'
import { readMobileEmbedFile, type MobileEmbedFileText } from './mobile-embed-files'

const FILE = { worktreeId: 'w', documentPath: 'docs/a.md', path: './b.html' }

/** A computer with one file; while `isSlow` what it answers is on its way until `arrive`. */
function computer(text: string) {
  const got: string[] = []
  const coming: (() => void)[] = []
  let mtime = 1
  const answer = (method: string): object => {
    const bytes = Buffer.from(text)
    if (method === 'files.stat') {
      return { size: bytes.byteLength, isDirectory: false, mtime, ctime: mtime }
    }
    return method === 'files.read'
      ? { content: text, truncated: false, byteLength: bytes.byteLength }
      : { contentBase64: bytes.toString('base64'), bytesRead: bytes.byteLength, eof: true }
  }
  const phone: MobileFilePreviewRpcSender = {
    async sendRequest(method) {
      got.push(method.replace('files.', ''))
      const result = answer(method)
      if (host.isSlow) {
        await new Promise<void>((resolve) => coming.push(resolve))
      }
      return { id: '1', ok: true, result }
    }
  }
  const host = {
    isSlow: false,
    got,
    phone,
    write(next: string) {
      text = next
      mtime += 1
    },
    arrive() {
      host.isSlow = false
      coming.splice(0).forEach((resolve) => resolve())
    }
  }
  return host
}

const settle = () => new Promise((resolve) => setTimeout(resolve))
const ask = (
  { phone }: ReturnType<typeof computer>,
  held: MobileEmbedFileText | null = null,
  isAgain = held !== null
) => {
  const left = new AbortController()
  const text = readMobileEmbedFile(phone, FILE, { held, isAgain, signal: left.signal })
  text.catch(() => undefined)
  return { text, leave: () => left.abort() }
}

describe('a file beside a document', () => {
  it('is sent once to all that want it, and not again while it stays as it is', async () => {
    const host = computer('one')
    const [first] = await Promise.all([ask(host).text, ask(host).text])
    expect(host.got).toEqual(['read'])

    const [again] = await Promise.all([ask(host, first).text, ask(host, first).text])
    host.got.length = 0
    expect(await ask(host, again).text).toMatchObject({ content: 'one' })
    expect(host.got).toEqual(['stat'])
  })

  it('is as it is now for one that was told of a change, whatever is still on its way', async () => {
    const host = computer('one')
    const held = await ask(host).text
    host.write('two')
    host.isSlow = true
    const before = ask(host, held)
    await settle()
    host.write('three')
    const told = ask(host, held)
    await settle()
    host.arrive()

    expect(await told.text).toMatchObject({ content: 'three' })
    await before.text.catch(() => undefined)
    expect(await ask(host, await told.text).text).toMatchObject({ content: 'three' })
  })

  it('still comes when the one that asked first has left, and is dropped once all have', async () => {
    const host = computer('one')
    const held = await ask(host).text
    host.write('two')
    host.isSlow = true
    const [first, other] = [ask(host, held), ask(host, held)]
    await settle()
    first.leave()
    host.arrive()
    expect(await other.text).toMatchObject({ content: 'two' })

    host.write('three')
    host.isSlow = true
    host.got.length = 0
    const [third, fourth] = [ask(host, held), ask(host, held)]
    await settle()
    third.leave()
    fourth.leave()
    host.arrive()
    await settle()
    expect(host.got).toEqual(['stat'])
    expect(await ask(host, held).text).toMatchObject({ content: 'three' })
  })
})
