import { expect, it } from 'vitest'
import { readTextColors } from './text-colors'

it('lets a document give its text colors, and no other style', () => {
  expect(readTextColors('color: rgb(216,57,49)')).toBe('color: rgb(216,57,49)')
  expect(readTextColors('background-color: rgba(255,246,122,0.8);')).toBe(
    'background-color: rgba(255,246,122,0.8); color: #171717'
  )
  expect(readTextColors('color: red; background-color: #000')).toBe(
    'color: red; background-color: #000'
  )
  for (const style of [
    'position: fixed',
    'color: red; position: fixed',
    'background-color: url(https://example.com/a.png)',
    'color: var(--x)',
    'color: red; } body { display: none'
  ]) {
    expect(readTextColors(style)).toBeNull()
  }
})
