import { expect, it } from 'vitest'
import {
  applyMentionSuggestion,
  deriveComposerAutocomplete
} from '../native-chat/input/composer/native-chat-composer-autocomplete'

it('completes a hash file token at the caret with the existing quoted file reference', () => {
  const text = '检查 #报，完成后返回'
  const caret = text.indexOf('，')
  expect(deriveComposerAutocomplete(text, caret, [])).toEqual({
    mode: 'mention',
    query: '报',
    triggerKey: '#:3',
    fileOnly: true
  })
  expect(applyMentionSuggestion(text, caret, '项目/周 报.md')).toEqual({
    draft: '检查 @"项目/周 报.md" ，完成后返回',
    caret: '检查 @"项目/周 报.md" '.length
  })
  expect(deriveComposerAutocomplete('@报', 2, [])).toEqual({
    mode: 'mention',
    query: '报',
    triggerKey: '@:0'
  })
})

it.each(['# 标题', '##', '## 标题', '链接#章节'])('leaves prose unchanged in %s', (text) => {
  expect(deriveComposerAutocomplete(text, text.length, [])).toEqual({ mode: 'none' })
  expect(applyMentionSuggestion(text, text.length, 'README.md')).toEqual({
    draft: text,
    caret: text.length
  })
})
