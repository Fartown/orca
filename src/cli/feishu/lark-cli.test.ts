import { expect, it } from 'vitest'
import { z } from 'zod'
import { readLarkAnswer } from './lark-cli'

const answer = z.object({ data: z.unknown() })
const read = (result: Partial<Parameters<typeof readLarkAnswer>[1]>): unknown =>
  readLarkAnswer(
    'docs +create',
    { code: 0, stdout: '', stderr: '', timedOut: false, ...result },
    answer
  )

it('takes an answer of lark-cli only when it did what it was asked', () => {
  const stdout = '{"ok":true,"data":{"id":1}}'
  expect(read({ stdout, stderr: 'warning: {old}' })).toEqual({ data: { id: 1 } })

  expect(() => read({ stdout, code: 3, stderr: 'broken pipe' })).toThrow('broken pipe')
  expect(() => read({ stdout, code: null, timedOut: true })).toThrow('it took too long')
  expect(() =>
    read({ stdout, code: 1, stderr: '{"ok":false,"error":{"type":"api","message":"half done"}}' })
  ).toThrow('Feishu refused this: half done')
})

it('takes the document that was made without some of its files', () => {
  const data = { document: { document_id: 'a' }, local_resource_failures: [{ kind: 'image' }] }
  expect(read({ code: 1, stdout: JSON.stringify({ ok: false, data }) })).toEqual({ data })
})
