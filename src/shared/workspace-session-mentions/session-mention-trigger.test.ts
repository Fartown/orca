import { expect, it } from 'vitest'
import {
  applyMentionSuggestion,
  deriveComposerAutocomplete,
  matchMentionTrigger
} from '../native-chat/input/composer/native-chat-composer-autocomplete'

it('keeps a file and a workspace session with the same name in separate menus', () => {
  const text = '检查 #报告，完成后返回'
  const caret = text.indexOf('，')
  expect(deriveComposerAutocomplete(text, caret, [])).toEqual({
    mode: 'mention',
    query: '报告',
    triggerKey: '#:3',
    sessionOnly: true
  })
  expect(applyMentionSuggestion(text, caret, '项目/周 报.md')).toEqual({ draft: text, caret })
  const fileDraft = text.replace('#', '@')
  expect(deriveComposerAutocomplete(fileDraft, caret, [])).toEqual({
    mode: 'mention',
    query: '报告',
    triggerKey: '@:3'
  })
  expect(applyMentionSuggestion(fileDraft, caret, '项目/周 报.md')).toEqual({
    draft: '检查 @"项目/周 报.md" ，完成后返回',
    caret: '检查 @"项目/周 报.md" '.length
  })
})

it('filters a spaced session name only against workspace sessions', () => {
  const member = (name: string) => name === 'Ops Team'
  const session = (name: string) => name === 'Review Notes'
  expect(matchMentionTrigger('#Review Notes', member, session)).toEqual({
    query: 'Review Notes',
    start: 0,
    sessionOnly: true
  })
  expect(matchMentionTrigger('@Ops #1', (name) => name === 'Ops #1', session)).toEqual({
    query: 'Ops #1',
    start: 0
  })
  expect(
    matchMentionTrigger('#Support @Night', member, (name) => name === 'Support @Night')
  ).toEqual({
    query: 'Support @Night',
    start: 0,
    sessionOnly: true
  })
  expect(matchMentionTrigger('@Ops #1 Team', (name) => name === 'Ops #1 Team', session)).toEqual({
    query: 'Ops #1 Team',
    start: 0
  })
  expect(
    matchMentionTrigger(
      '@Ops #1 Te',
      (name) => 'Ops #1 Team'.startsWith(name),
      () => true
    )
  ).toEqual({
    query: 'Ops #1 Te',
    start: 0
  })
  expect(matchMentionTrigger('@Review Notes', member, session)).toBeNull()
  expect(matchMentionTrigger('#Ops Team', member, session)).toBeNull()
  expect(matchMentionTrigger('@Ops Team', member, session)).toEqual({ query: 'Ops Team', start: 0 })
})

it('keeps embedded sigils inside a multiword name through completion', () => {
  const title = 'PR#178@QA Review'
  const prefix = '请检查 '
  for (const query of ['PR#178@QA ', 'PR#178@QA Re', title]) {
    expect(
      matchMentionTrigger(`${prefix}#${query}`, undefined, (q) => title.startsWith(q))
    ).toEqual({
      query,
      start: prefix.length,
      sessionOnly: true
    })
  }
  const draft = '#PR#178@QA @README'
  expect(matchMentionTrigger(draft, undefined, (q) => title.startsWith(q))).toEqual({
    query: 'README',
    start: draft.indexOf('@README')
  })
  const member = 'Ops@EU #1 Team'
  expect(matchMentionTrigger(`@${member}`, (q) => member.startsWith(q))).toEqual({
    query: member,
    start: 0
  })
})

it('keeps a full-length multiword session name in the picker', () => {
  const title = `QA ${'x'.repeat(197)}`
  expect(matchMentionTrigger(`#${title}`, undefined, (name) => name === title)).toEqual({
    query: title,
    start: 0,
    sessionOnly: true
  })
  expect(matchMentionTrigger(`@${title}`, () => true)).toBeNull()
})

it.each(['# 标题', '##', '## 标题', '##Release Notes', '链接#章节'])(
  'leaves prose unchanged in %s',
  (text) => {
    expect(
      matchMentionTrigger(
        text,
        () => true,
        () => true
      )
    ).toBeNull()
    expect(applyMentionSuggestion(text, text.length, 'README.md')).toEqual({
      draft: text,
      caret: text.length
    })
  }
)
