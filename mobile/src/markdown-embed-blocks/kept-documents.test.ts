import { expect, it } from 'vitest'
import { documentsToKeep } from './kept-documents'

it('keeps the last documents worth it, three at most, until their tabs close', () => {
  const worth = new Set(['a', 'b', 'c', 'd'])
  let mounted: readonly string[] = []
  /** Each letter is an open tab; `shown` is the one looked at, none when it is not a document. */
  const look = (open: string, shown: string | null): string => {
    mounted = documentsToKeep(mounted, { shown, worth, open: Array.from(open) })
    return mounted.join('')
  }
  expect(look('abcdx', 'a')).toBe('a')
  expect(look('abcdx', null)).toBe('a')
  expect(look('abcdx', 'x')).toBe('xa')
  expect(look('abcdx', 'b')).toBe('ba')
  expect(look('abcdx', 'c')).toBe('cba')
  expect(look('abcdx', 'd')).toBe('dcb')
  expect(look('abcdx', 'b')).toBe('bdc')
  expect(look('abdx', 'b')).toBe('bd')
  expect(look('adx', null)).toBe('d')
  expect(look('', null)).toBe('')
})
