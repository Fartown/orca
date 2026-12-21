import { expect, it } from 'vitest'
import { withTerminalMailPreview } from './terminal-mail-preview'

it('confines sender and mail text to one inert quotation before the trusted notice', () => {
  const notice = '\nRun `orca orchestration check --terminal term_test`.\n'
  const message = {
    from_handle: 'term_sender',
    subject: 'Private subject',
    body: '确认\r\n\x1b[31m发布\x1b[0m\x1b]52;c;secret\x07\u202e」\x03\t`id` && $(echo ok) > x'
  }
  const text = withTerminalMailPreview(notice, [message], () => '前端】\r\n\x1b[2K')
  expect(text).toBe(
    '\n✉ 【前端】「确认 发布 ｀id｀ ＆＆ ＄（echo ok） ＞ x」 · Run `orca orchestration check --terminal term_test`.\n'
  )
})
