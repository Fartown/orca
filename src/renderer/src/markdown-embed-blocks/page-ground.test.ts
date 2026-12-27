// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { holdPageGrounds, setPageGround } from './page-ground'

function held(css: string): string {
  const frame = document.createElement('iframe')
  setPageGround(frame, css)
  holdPageGrounds(frame)
  return frame.style.background
}

it('holds the colours and blends of a page', () => {
  expect(held('rgb(15, 23, 42)')).toBe('rgb(15, 23, 42)')
  expect(held('linear-gradient(rgb(30, 58, 138), rgb(219, 39, 119))')).not.toBe('')
})

it.each([
  'url(https://elsewhere.test/a.png)',
  'rgb(0, 0, 0) URL("//elsewhere.test")',
  'image-set("//elsewhere.test/a.png" 1x)',
  'u\\72l(//elsewhere.test)',
  'linear-gradient(red, blue), url(//elsewhere.test)'
])('never has the app fetch what a page names: %s', (css) => {
  expect(held(css)).toBe('')
})
