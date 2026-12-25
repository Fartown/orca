import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PageFileReply } from '../../shared/markdown-embed-blocks/page-file-reply'
import { createPageFileReplies, type PageFileAnswer } from './page-file-replies'
import { createPageRequests } from './page-requests'

const MINUTE = 60_000

const answerOf = (body: Buffer): PageFileAnswer => ({
  status: 201,
  url: 'https://site.test/orders',
  type: 'video/mp4',
  headers: { location: '/orders/7' },
  body
})
const endOfBody = (text: string, ahead = 0) => ({
  bodyBase64: Buffer.from(text).toString('base64'),
  bodySize: ahead + text.length
})
const partOf = ({ bodyBase64 }: PageFileReply): Buffer => Buffer.from(bodyBase64, 'base64')

function site(answer: Buffer | null = Buffer.from('made')) {
  const got: string[] = []
  let open = (): void => undefined
  const opened = new Promise<void>((resolve) => (open = resolve))
  const requests = createPageRequests(
    async (_request: ReturnType<typeof endOfBody>, body: Buffer) => {
      got.push(body.toString())
      await opened
      return answer && answerOf(answer)
    }
  )
  return { got, open, requests }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('createPageRequests', () => {
  it('sends a request once while its answer is fetched in parts and asked for again', async () => {
    const whole = Buffer.concat([
      Buffer.alloc(2_250_000, 1),
      Buffer.alloc(2_250_000, 2),
      Buffer.alloc(9, 3)
    ])
    const { got, open, requests } = site(whole)

    // The site thinks for longer than one reply may take.
    const first = requests.answer('phone/1', 0, endOfBody('one'))
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await first).toMatchObject({ status: 0, bodyBase64: '' })
    // The connection is lost before the site answers.
    const lost = requests.answer('phone/1', 0)
    const again = requests.answer('phone/1', 0)
    open()
    await lost
    expect(await again).toMatchObject({
      status: 201,
      size: whole.length,
      headers: { location: '/orders/7' }
    })
    const parts = [await again]
    for (const offset of [2_250_000, 4_500_000]) {
      // A slow phone is not one that went away.
      await vi.advanceTimersByTimeAsync(0.9 * MINUTE)
      parts.push(await requests.answer('phone/1', offset))
    }
    expect(Buffer.concat(parts.map(partOf)).equals(whole)).toBe(true)
    // It is lost once more with the last part on its way.
    expect(partOf(await requests.answer('phone/1', 4_500_000)).equals(Buffer.alloc(9, 3))).toBe(
      true
    )
    // Even the message that carried the request may arrive twice.
    await requests.answer('phone/1', 0, endOfBody('one'))
    expect(got).toEqual(['one'])
  })

  it('never sends a request again, however long after its answer was let go', async () => {
    const { got, open, requests } = site()
    open()
    await requests.answer('phone/1', 0, endOfBody('+1'))
    await vi.advanceTimersByTimeAsync(10 * MINUTE)
    await expect(requests.answer('phone/1', 0)).rejects.toThrow('page_file_gone')
    await expect(requests.answer('phone/1', 0, endOfBody('+1'))).rejects.toThrow(
      'page_request_sent_before'
    )
    // Two alike requests of a page are two.
    await requests.answer('phone/2', 0, endOfBody('+1'))
    expect(got).toEqual(['+1', '+1'])
  })

  it('sends nothing for a phone that asks about a request it does not know, or that failed', async () => {
    const { got, open, requests } = site(null)
    open()
    await expect(requests.answer('phone/1', 0)).rejects.toThrow('page_file_gone')
    await expect(requests.answer('phone/1', 0, endOfBody('x'))).rejects.toThrow(
      'page_file_unavailable'
    )
    await expect(requests.answer('phone/1', 0, endOfBody('x'))).rejects.toThrow()
    expect(got).toEqual(['x'])
  })

  it('puts a body that came in parts together, however slowly they come', async () => {
    const { got, open, requests } = site()
    open()
    requests.addToBody('phone/1', 0, Buffer.from('ab'))
    await vi.advanceTimersByTimeAsync(0.9 * MINUTE)
    requests.addToBody('phone/1', 2, Buffer.from('cd'))
    requests.addToBody('phone/1', 2, Buffer.from('cd'))
    await vi.advanceTimersByTimeAsync(0.9 * MINUTE)
    await requests.answer('phone/1', 0, endOfBody('e', 4))
    expect(got).toEqual(['abcde'])
  })

  it('sends no body that has lost any of its parts', async () => {
    const { got, open, requests } = site()
    open()
    requests.addToBody('phone/1', 0, Buffer.from('ab'))
    expect(() => requests.addToBody('phone/1', 5, Buffer.from('f'))).toThrow(
      'page_request_not_sent'
    )
    await expect(requests.answer('phone/1', 0, endOfBody('e', 4))).rejects.toThrow(
      'page_request_not_sent'
    )
    requests.addToBody('phone/2', 0, Buffer.from('ab'))
    await vi.advanceTimersByTimeAsync(2 * MINUTE)
    await expect(requests.answer('phone/2', 0, endOfBody('c', 2))).rejects.toThrow(
      'page_request_not_sent'
    )
    expect(got).toEqual([])
  })
})

describe('createPageFileReplies', () => {
  it('keeps two answers from the same address apart while both are fetched in parts', async () => {
    const reply = createPageFileReplies()
    const bring = (fill: number) => async () => answerOf(Buffer.alloc(3_000_000, fill))
    const one = [await reply('read/1', 0, bring(1))]
    const other = [await reply('read/2', 0, bring(2))]
    one.push(await reply('read/1', 2_250_000))
    other.push(await reply('read/2', 2_250_000))
    expect(Buffer.concat(one.map(partOf)).equals(Buffer.alloc(3_000_000, 1))).toBe(true)
    expect(Buffer.concat(other.map(partOf)).equals(Buffer.alloc(3_000_000, 2))).toBe(true)
  })
})
