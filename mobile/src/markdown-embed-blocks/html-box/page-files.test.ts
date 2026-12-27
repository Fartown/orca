import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PageFileReply } from '../../../../src/shared/markdown-embed-blocks/page-file-reply'
import type { MobileFilePreviewRpcSender } from '../../files/preview/mobile-file-preview-operations'
import { markRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import { PageRequestNotSentError, pageFilesFrom } from './page-files'
import { createPageContact } from './use-page-contact'

type Message = { method: string; params: Record<string, unknown> }
type Outcome = PageFileReply | Record<string, never> | Error | 'lost' | 'swallowed'

const reply = (body: string, more?: Partial<PageFileReply>): PageFileReply => ({
  status: 200,
  url: 'https://site.test/',
  type: 'text/plain',
  headers: {},
  gzip: false,
  size: body.length,
  bodyBase64: Buffer.from(body).toString('base64'),
  ...more
})
const NOT_YET = reply('', { status: 0 })

/**
 * A computer that answers one message after another. A connection that broke before the answer was
 * there has it `lost`; the app that did not get it to its page has it `swallowed`, and nobody is told.
 */
function computer(...outcomes: Outcome[]) {
  const got: Message[] = []
  const client: MobileFilePreviewRpcSender = {
    async sendRequest(method, params) {
      got.push({ method, params: { ...(typeof params === 'object' ? params : null) } })
      const outcome = outcomes.shift() ?? {}
      if (outcome === 'lost') {
        throw markRpcDeliveryUnknown(new Error('Connection closed'))
      }
      if (outcome === 'swallowed') {
        return new Promise(() => undefined)
      }
      return outcome instanceof Error
        ? { id: '1', ok: false, error: { code: 'runtime_error', message: outcome.message } }
        : { id: '1', ok: true, result: outcome }
    }
  }
  return { got, client }
}

const order = (body = 'one') => ({
  url: 'https://site.test/orders',
  method: 'POST' as const,
  headers: { 'content-type': 'text/plain' },
  body: new TextEncoder().encode(body).buffer
})
const textOf = ({ body }: { body: Uint8Array }): string => new TextDecoder().decode(body)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('what a page sends', () => {
  it('goes out once, and only its answer is asked for once the phone is back in contact', async () => {
    const contact = createPageContact()
    const { got, client } = computer('lost', NOT_YET, reply('made'))
    contact.set(client)
    const answer = pageFilesFrom(contact).send(order())
    // The connection does not yet know that it is broken.
    await vi.advanceTimersByTimeAsync(30_000)
    expect(got).toHaveLength(1)
    contact.set(null)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(got).toHaveLength(1)
    contact.set(client)
    expect(textOf(await answer)).toBe('made')

    const [first, ...later] = got.map(({ params }) => params)
    expect(first).toMatchObject({ request: { bodySize: 3 } })
    expect(later).toEqual([
      { id: first?.id, offset: 0 },
      { id: first?.id, offset: 0 }
    ])
  })

  it('has its answer asked for at once by a phone that was back before it learned of the break', async () => {
    const contact = createPageContact()
    const later = computer(reply('made'))
    contact.set({
      async sendRequest() {
        contact.set(null)
        contact.set(later.client)
        throw markRpcDeliveryUnknown(new Error('Connection closed'))
      }
    })
    expect(textOf(await pageFilesFrom(contact).send(order()))).toBe('made')
    expect(later.got).toHaveLength(1)
  })

  it('has its answer asked for, and goes out no second time, when the app swallows the answer', async () => {
    const contact = createPageContact()
    const files = pageFilesFrom(contact)
    const { got, client } = computer('swallowed', reply('made'))
    contact.set(client)
    const answer = files.send(order())
    await vi.advanceTimersByTimeAsync(41_000)
    expect(textOf(await answer)).toBe('made')
    expect(got[0]?.params).toMatchObject({ request: { bodySize: 3 } })
    expect(got.slice(1).map(({ params }) => params)).toEqual([{ id: got[0]?.params.id, offset: 0 }])

    const silent = computer('swallowed', 'swallowed', 'swallowed')
    contact.set(silent.client)
    const never = files.send(order()).catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(150_000)
    expect(await never).not.toBeInstanceOf(PageRequestNotSentError)
    expect(silent.got.map(({ params }) => 'request' in params && params.request)).toEqual([
      expect.anything(),
      undefined
    ])
  })

  it('is waited for no longer than a minute out of contact, nor for a page that is gone', async () => {
    const contact = createPageContact()
    contact.set(computer('lost').client)
    const answer = pageFilesFrom(contact)
      .send(order())
      .catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(61_000)
    expect(await answer).not.toBeInstanceOf(PageRequestNotSentError)

    const page = new AbortController()
    contact.set(computer('lost').client)
    const unwanted = pageFilesFrom(contact, page.signal).send(order())
    page.abort(new Error('gone'))
    await expect(unwanted).rejects.toThrow('gone')
  })

  it('is told to be unsent when it never left, or the computer has not got all of it', async () => {
    const contact = createPageContact()
    const files = pageFilesFrom(contact)
    await expect(files.send(order())).rejects.toBeInstanceOf(PageRequestNotSentError)

    const large = order('x'.repeat(1_000_000))
    const whole = computer({}, {}, new Error('page_request_not_sent'))
    contact.set(whole.client)
    await expect(files.send(large)).rejects.toBeInstanceOf(PageRequestNotSentError)
    expect(whole.got.map(({ method, params }) => [method, params.offset])).toEqual([
      ['markdownEmbed.pageBody', 0],
      ['markdownEmbed.pageBody', 390_000],
      ['markdownEmbed.pageSend', 0]
    ])
    expect(whole.got[2]?.params.request).toMatchObject({
      bodySize: 1_000_000,
      bodyBase64: Buffer.from('x'.repeat(220_000)).toString('base64')
    })

    const broken = computer({}, 'lost')
    contact.set(broken.client)
    await expect(files.send(large)).rejects.toBeInstanceOf(PageRequestNotSentError)
    expect(broken.got).toHaveLength(2)
  })
})

describe('what a page reads', () => {
  it('comes in parts of one answer, over whichever connection there is', async () => {
    const contact = createPageContact()
    const files = pageFilesFrom(contact)
    const later = computer(reply('b', { size: 2 }))
    const first = computer(NOT_YET, reply('a', { size: 2 }))
    contact.set({
      async sendRequest(...message) {
        const answer = await first.client.sendRequest(...message)
        if (first.got.length === 2) {
          contact.set(later.client)
        }
        return answer
      }
    })
    expect(textOf(await files.ask('https://site.test/', {}, 'HEAD'))).toBe('ab')
    const [asked, again] = first.got.map(({ params }) => params)
    expect(asked).toMatchObject({ file: { url: 'https://site.test/', method: 'HEAD' } })
    expect(again).toEqual({ id: asked?.id, offset: 0 })
    expect(later.got.map(({ params }) => params)).toEqual([{ id: asked?.id, offset: 1 }])
  })

  it('is told apart from another read of the same address', async () => {
    const contact = createPageContact()
    const { got, client } = computer(reply('1'), reply('2'))
    contact.set(client)
    const files = pageFilesFrom(contact)
    const ask = () => files.ask('https://site.test/', {})
    expect((await Promise.all([ask(), ask()])).map(textOf)).toEqual(['1', '2'])
    expect(got[0]?.params.id).not.toBe(got[1]?.params.id)
  })

  it('is asked for again when some of it could not be had', async () => {
    const contact = createPageContact()
    const modules = JSON.stringify({ sources: [], modules: [] })
    const { got, client } = computer(reply(modules, { status: 206 }), reply(modules))
    contact.set(client)
    const files = pageFilesFrom(contact)
    const names = { entries: ['https://site.test/a.js'], sources: [], imports: {} }
    await files.modules(names)
    await files.modules(names)
    await files.modules(names)
    expect(got).toHaveLength(2)

    const url = 'https://site.test/all.css'
    const sheets = computer(reply('@import "/a.css";b{}', { url }), new Error('gone'), reply('a{}'))
    contact.set(sheets.client)
    expect(textOf(await files.style(url))).toBe('b{}')
    expect(textOf(await files.style(url))).toBe('a{}b{}')
    expect(textOf(await files.style(url))).toBe('a{}b{}')
    expect(sheets.got).toHaveLength(3)
  })

  it('is over with its page, unless another page waits for the same', async () => {
    const contact = createPageContact()
    const { got, client } = computer(...Array.from({ length: 6 }, () => 'swallowed' as const))
    contact.set(client)
    const [one, other] = [new AbortController(), new AbortController()]
    const ofOne = pageFilesFrom(contact, one.signal)
    const ofOther = pageFilesFrom(contact, other.signal)
    const addresses = Array.from({ length: 9 }, (_, index) => `https://site.test/${index}.js`)
    const left = Promise.allSettled(addresses.map((address) => ofOne.file(address)))
    const shared = [ofOther.file(addresses[0] ?? ''), ofOther.file(addresses[8] ?? '')]
    await vi.advanceTimersByTimeAsync(0)
    expect(got).toHaveLength(6)

    contact.set(computer(reply('8')).client)
    one.abort()
    expect((await left).every(({ status }) => status === 'rejected')).toBe(true)
    expect(textOf(await shared[1]!)).toBe('8')
    other.abort()
    await expect(shared[0]).rejects.toThrow()

    const again = computer(reply('0'), reply('7'))
    contact.set(again.client)
    expect(textOf(await pageFilesFrom(contact).file(addresses[0] ?? ''))).toBe('0')
    expect(textOf(await pageFilesFrom(contact).file(addresses[7] ?? ''))).toBe('7')
  })

  it('makes room for others when the app swallows the answers', async () => {
    const contact = createPageContact()
    const files = pageFilesFrom(contact)
    const { client } = computer(
      ...Array.from({ length: 6 }, () => 'swallowed' as const),
      reply('7')
    )
    contact.set(client)
    const ask = () => files.ask('https://site.test/', {}).then(textOf, () => 'failed')
    const answers = Promise.all(Array.from({ length: 7 }, ask))
    await vi.advanceTimersByTimeAsync(41_000)
    expect(await answers).toEqual([...Array.from({ length: 6 }, () => 'failed'), '7'])
  })
})
