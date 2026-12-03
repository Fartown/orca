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

it.each(['# 标题', '##', '## 标题', '链接#章节'])('leaves prose unchanged in %s', (text) => {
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
})
