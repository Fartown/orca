import { describe, expect, it } from 'vitest'
import { createPageFileReplies, type PageFileAnswer } from './page-file-replies'
import { createPageRequests } from './page-requests'

const answerOf = (body: Buffer): PageFileAnswer => ({
  status: 201,
  url: 'https://site.test/orders',
  type: 'application/octet-stream',
  body
})

function site(answer: Buffer | null = Buffer.from('made')) {
  const got: string[] = []
  let open = (): void => undefined
  const opened = new Promise<void>((resolve) => (open = resolve))
  const requests = createPageRequests(async (method: string, body: Buffer) => {
    got.push(`${method} ${body.toString()}`)
    await opened
    return answer && answerOf(answer)
  })
  return { got, open, requests }
}

describe('createPageRequests', () => {
  it('sends a request once while its answer is fetched in parts and asked for again', async () => {
    const whole = Buffer.alloc(5_000_000, 7)
    const { got, open, requests } = site(whole)
    const reply = createPageFileReplies()
    const ask = (offset: number, request?: string) =>
      reply('phone/1', offset, async () => {
        const answer = await requests.answer('phone/1', request, Buffer.from('one'))
        return { ...answer!, type: 'video/mp4' }
      })

    // The connection is lost before the site answers, and once more after the first part.
    const lost = ask(0, 'POST')
    const again = ask(0)
    open()
    await lost
    const first = await again
    expect(first).toMatchObject({ status: 201, size: 5_000_000 })
    await ask(0)
    const parts = [first.bodyBase64]
    for (let had = 2_250_000; had < 5_000_000; had += 2_250_000) {
      parts.push((await ask(had)).bodyBase64)
    }
    expect(Buffer.concat(parts.map((part) => Buffer.from(part, 'base64'))).equals(whole)).toBe(true)
    // Even the message that carried the request may arrive twice.
    await ask(0, 'POST')
    expect(got).toEqual(['POST one'])
  })

  it('sends two alike requests twice', async () => {
    const { got, open, requests } = site()
    open()
    await requests.answer('phone/1', 'POST', Buffer.from('+1'))
    await requests.answer('phone/2', 'POST', Buffer.from('+1'))
    expect(got).toEqual(['POST +1', 'POST +1'])
  })

  it('sends nothing for a phone that asks about a request it does not know, or that failed', async () => {
    const { got, open, requests } = site(null)
    open()
    await expect(requests.answer('phone/1')).rejects.toThrow('page_request_unknown')
    expect(await requests.answer('phone/1', 'DELETE')).toBeNull()
    expect(await requests.answer('phone/1')).toBeNull()
    expect(await requests.answer('phone/1', 'DELETE')).toBeNull()
    expect(got).toEqual(['DELETE '])
  })

  it('puts a body that came in parts together once, and refuses one with a gap', async () => {
    const { got, open, requests } = site()
    open()
    requests.addToBody('phone/1', 0, Buffer.from('ab'))
    requests.addToBody('phone/1', 2, Buffer.from('cd'))
    requests.addToBody('phone/1', 2, Buffer.from('cd'))
    expect(() => requests.addToBody('phone/1', 5, Buffer.from('f'))).toThrow()
    await requests.answer('phone/1', 'PUT', Buffer.from('e'))
    expect(got).toEqual(['PUT abcde'])
  })
})
