import { expect, it } from 'vitest'
import { readOmpComposerDraft } from '../../shared/terminal/input/omp-composer'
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

it('keeps user edits on both sides of wrapped mail behind an OMP compaction chip', () => {
  const rows = [
    '╰─ Shake [cold] draft',
    '                ✉ 【前端】「完',
    '成」',
    '                run'
  ]
  const rowsBelow = ['                more']
  expect(
    readOmpComposerDraft({
      rows,
      rowsBelow,
      rowsWrapped: [false, false, true, false],
      typedRows: rows,
      typedRowsBelow: rowsBelow,
      promptGlyphBoldRows: [],
      beforeCursor: '                r',
      afterCursor: 'un',
      rawAfterCursor: 'un',
      cursorHidden: false,
      cursorViewportRow: 3
    })
  ).toBe('draft\n✉ 【前端】「完成」\nrun\nmore')
})
