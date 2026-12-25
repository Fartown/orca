import { expect, it } from 'vitest'
import { keepBlockKeys, type DocumentBlock } from './block-keys'

/** `html:a` is a page that runs, everything else is plain text. */
const blocksOf = (written: string): DocumentBlock[] =>
  written.split(' ').map((block) => {
    const [kind, text] = block.split(':')
    return { kind, text, isLive: kind === 'html' }
  })

/** Which block of `before` each one of `after` is, by its number; `+` for a new one. */
function kept(before: string, after: string): string {
  const keyed = blocksOf(before).map((block, index) => ({ ...block, key: String(index + 1) }))
  let made = 0
  const keys = keepBlockKeys(keyed, blocksOf(after), () => `+${(made += 1)}`)
  expect(new Set(keys).size).toBe(keys.length)
  return keys.map((key) => (key.startsWith('+') ? '+' : key)).join(' ')
}

it.each([
  ['written above', 'p:a html:x p:b', 'h2:n p:m p:a html:x p:b', '+ + 1 2 3'],
  ['written between two pages', 'html:x html:y', 'html:x p:n html:z html:y', '1 + + 2'],
  ['a page above is gone', 'html:x p:a html:y p:b', 'p:a html:y p:b', '2 3 4'],
  [
    'pages that trade places',
    'p:a html:x p:b html:y p:c',
    'p:a html:y p:b html:x p:c',
    '1 4 + 2 5'
  ],
  ['a text is put above the page it was below', 'html:x p:a p:b', 'p:a html:x p:b', '+ 1 3'],
  ['a page is written anew, below new text', 'p:a html:x p:b', 'p:a p:n html:z p:b', '1 + 2 3'],
  ['two pages that are the same', 'p:a html:x html:x p:b', 'p:n html:x html:x p:b', '1 2 3 4'],
  ['the first of two that are the same is gone', 'html:x p:a html:x p:b', 'html:x p:b', '3 4'],
  ['the second of two that are the same is gone', 'html:x p:a html:x p:b', 'html:x p:a', '1 2'],
  [
    'rules between sections',
    'hr: p:a hr: html:x hr: p:b',
    'p:n hr: p:c hr: p:a hr: html:x hr: p:d',
    '+ + + 1 2 3 4 5 6'
  ],
  ['nothing is left', 'html:x p:a', 'h2:n', '+']
])('%s', (_, before, after, expected) => {
  expect(kept(before, after)).toBe(expected)
})
