import { expect, it } from 'vitest'
import { readTextColors } from './text-colors'

it('lets a document give its text colors, and no other style', () => {
  expect(readTextColors('color: rgb(216,57,49)')).toEqual({
    classes: ['orca-text-ink'],
    style: '--text-ink:rgb(216,57,49);--text-ink-dark:#fa7873'
  })
  expect(readTextColors('background-color: rgba(255,246,122,0.8);')).toEqual({
    classes: ['orca-text-ink', 'orca-text-fill'],
    style:
      '--text-ink:#171717;--text-ink-dark:#fafafa;--text-fill:rgba(255,246,122,0.8);--text-fill-dark:rgba(245,226,49,0.16)'
  })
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
