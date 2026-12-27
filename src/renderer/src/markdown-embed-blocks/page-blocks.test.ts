// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { pageTexts, placeOfPage } from './page-blocks'

const SOURCE = '<input>'
type Block = { file?: string; isRead?: boolean }

/** Where a document with these blocks has each of its pages, all of the same source. */
function places(blocks: Block[]): (string | null)[] {
  const root = document.createElement('div')
  root.className = 'markdown-body'
  return blocks
    .map(({ file, isRead = true }) => {
      const place = document.createElement('div')
      if (file) {
        place.dataset.pageFile = file
      }
      root.append(place)
      const page = document.createElement('div')
      if (isRead) {
        page.dataset.pageBlock = ''
        pageTexts.set(page, SOURCE)
      }
      place.append(page)
      return page
    })
    .map((page) => placeOfPage(page, SOURCE))
}

it('gives what a reader did in a page back to that page alone, never to one written just like it', () => {
  const [first, second] = places([{ file: 'a.html' }, { file: 'a.html' }])
  expect(first).not.toBe(second)
  // The first of them is slow to come this time, or its file is gone.
  expect(places([{ file: 'a.html', isRead: false }, { file: 'a.html' }])).toEqual([null, second])
  // Another file may hold the same page.
  expect(places([{ file: 'b.html' }, { file: 'a.html' }, { file: 'a.html' }])[1]).toBe(first)
  // Which of three was one of two is anyone's guess.
  const three = places([{ file: 'a.html' }, { file: 'a.html' }, { file: 'a.html' }])
  expect(three.filter((place) => place === first || place === second)).toEqual([])
  const [written] = places([{}])
  expect(places([{ file: 'a.html' }, {}])).toEqual([places([{ file: 'a.html' }])[0], written])
})
