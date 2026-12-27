import { describe, expect, it } from 'vitest'
import { fromKeptValue, toKeptValue } from './kept-values'

const roundTrip = async (value: unknown): Promise<unknown> =>
  fromKeptValue(JSON.parse(JSON.stringify(await toKeptValue(value))))

describe('kept values', () => {
  it('brings back everything a page can put in a database', async () => {
    const value = {
      text: 'a "b" \\ 中文 🙂',
      list: [1, -2.5, null, true, undefined, ['o', { d: 1 }], []],
      odd: [Number.NaN, -0, Number.POSITIVE_INFINITY, 12345678901234567890n],
      when: new Date('2026-12-24T08:00:00.123Z'),
      byKey: new Map<unknown, unknown>([
        [{ a: 1 }, new Set(['x', 2])],
        ['k', new Map()]
      ]),
      rule: /a+\/b/gi,
      bytes: new Uint8Array([0, 255, 128]).buffer,
      part: new Float32Array(new Float32Array([9, 1.5, -2]).buffer, 4, 2),
      __proto__lookalike: { constructor: 'c' }
    }
    expect(await roundTrip(value)).toEqual(value)
  })

  it('brings back files with their names and types', async () => {
    const file = await roundTrip(
      new File([new Uint8Array([1, 2, 250])], '图.png', { type: 'image/png', lastModified: 7 })
    )
    expect(file).toBeInstanceOf(File)
    if (file instanceof File) {
      expect([file.name, file.type, file.lastModified]).toEqual(['图.png', 'image/png', 7])
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([1, 2, 250]))
    }
  })

  it('refuses a value that contains itself', async () => {
    const circle: { self?: unknown } = {}
    circle.self = [circle]
    await expect(toKeptValue(circle)).rejects.toMatchObject({ name: 'DataCloneError' })
  })
})
