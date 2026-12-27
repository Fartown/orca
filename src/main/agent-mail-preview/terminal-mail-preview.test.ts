import { expect, it } from 'vitest'
import { readOmpComposerDraft } from '../../shared/terminal/input/omp-composer'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { matchTerminalMail, terminalMailNotice } from './terminal-mail-receipt'
import { withTerminalMailPreview } from './terminal-mail-preview'

it('never attributes identical legacy previews to the wrong terminal', () => {
  const db = new OrchestrationDb(':memory:')
  try {
    const match = (text: string) => {
      const notice = terminalMailNotice(text)
      return notice && matchTerminalMail(db, notice, Date.UTC(2026, 11, 22), () => '校对')
    }
    const legacy =
      '✉ 【校对】「完成」 · You have 1 orchestration message. Run `orca orchestration check --terminal term_inbox`.'
    const add = (id: string, from: string) => {
      db.messages.insertMessage({ id, from, to: 'term_inbox', subject: '', body: '完成' })
      db.db.prepare("UPDATE messages SET delivered_at = '2026-12-22 00:00:00' WHERE id = ?").run(id)
    }
    add('msg_111111111111', 'term_first')
    expect(match(legacy)?.[0]?.from_handle).toBe('term_first')
    add('msg_222222222222', 'term_second')
    expect(match(legacy)).toBeNull()
    expect(
      matchTerminalMail(db, terminalMailNotice(legacy)!, Date.UTC(2026, 11, 22), (address) =>
        address === 'term_first' ? '新标题' : '校对'
      )
    ).toBeNull()
    const current =
      '【校对】「完成」 · You have 1 orchestration message (msg_222222222222). Run `orca orchestration check --terminal term_inbox`.'
    expect(match(current)?.[0]?.from_handle).toBe('term_second')
    expect(match(current.replace('校对', '旧标题'))?.[0]?.from_handle).toBe('term_second')
    expect(match(current.replace('完成', '篡改'))).toBeNull()
    expect(match(current.replace('term_inbox', 'term_other'))).toBeNull()
  } finally {
    db.close()
  }
})

it('accepts a dispatch receipt only for its assigned terminal', () => {
  const db = new OrchestrationDb(':memory:')
  try {
    const run = db.runs.createRun({
      objective: 'review',
      coordinatorHandle: 'term_coordinator',
      coordinatorPaneKey: null
    })
    const task = db.tasks.createTask({ spec: 'review', runId: run.id })
    const dispatch = db.dispatches.createDispatchContext({
      taskId: task.id,
      assigneeHandle: 'term_worker',
      creator: { kind: 'system' },
      maxDepth: 1
    })
    db.messages.insertMessage({
      id: 'msg_444444444444',
      from: 'term_coordinator',
      to: `dispatch:${dispatch.id}`,
      subject: '',
      body: '复核'
    })
    db.db.prepare("UPDATE messages SET delivered_at = '2026-12-22 00:00:00'").run()
    const text =
      '【协调】「复核」 · You have 1 orchestration message (msg_444444444444). Run `orca orchestration check --terminal term_worker`.'
    const match = (value: string) =>
      matchTerminalMail(db, terminalMailNotice(value)!, Date.UTC(2026, 11, 22), () => '协调')
    expect(match(text)?.[0]?.from_handle).toBe('term_coordinator')
    expect(match(text.replace('term_worker', 'term_other'))).toBeNull()
    expect(match(`✉ ${text.replace(' (msg_444444444444)', '')}`)?.[0]?.from_handle).toBe(
      'term_coordinator'
    )
  } finally {
    db.close()
  }
})

it('confines sender and mail text to one inert quotation before the trusted notice', () => {
  const notice = '\nRun `orca orchestration check --terminal term_test`.\n'
  const message = {
    from_handle: 'term_sender',
    subject: 'Private subject',
    body: '确认\r\n\x1b[31m发布\x1b[0m\x1b]52;c;secret\x07\u202e」\x03\t`id` && $(echo ok) > x'
  }
  const text = withTerminalMailPreview(notice, [message], () => '前端】\r\n\x1b[2K')
  expect(text).toBe(
    '\n【前端】「确认 发布 ｀id｀ ＆＆ ＄（echo ok） ＞ x」 · Run `orca orchestration check --terminal term_test`.\n'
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
