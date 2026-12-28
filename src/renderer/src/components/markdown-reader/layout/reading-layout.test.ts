import { describe, expect, it } from 'vitest'
import { readingLayout } from './reading-layout'

const layout = (over: Partial<Parameters<typeof readingLayout>[0]>) =>
  readingLayout({
    pane: 1400,
    width: 'medium',
    fontSize: 15,
    navWidth: 240,
    hasNav: true,
    hasNotes: true,
    hasOpenNotes: true,
    hasHeader: false,
    nav: 'auto',
    notes: 'auto',
    ...over
  })

describe('readingLayout', () => {
  it('opens panels by itself while the text stays clearly wider than the narrow one', () => {
    expect(layout({ pane: 1532 })).toMatchObject({ navDocked: true, notesDocked: true, size: 864 })
    expect(layout({ pane: 1531 })).toMatchObject({ navDocked: true, notesDocked: false })
    expect(layout({ pane: 1256 })).toMatchObject({ navDocked: true, notesDocked: false, size: 864 })
    expect(layout({ pane: 1255 })).toMatchObject({ navDocked: false, navFits: true })
  })

  it('puts a panel that is asked for beside the text down to 48 characters', () => {
    expect(layout({ pane: 1112, nav: 'open' })).toMatchObject({ navDocked: true, size: 720 })
    expect(layout({ pane: 1111, nav: 'open' })).toMatchObject({ navDocked: false, navFits: false })
    expect(layout({ pane: 1388, nav: 'open', notes: 'open' })).toMatchObject({
      navDocked: true,
      notesDocked: true,
      bothFit: true,
      size: 720
    })
    expect(layout({ pane: 1387, nav: 'open', notes: 'open' })).toMatchObject({
      navDocked: true,
      notesDocked: false,
      bothFit: false
    })
  })

  it('never puts the text under a docked panel', () => {
    for (let pane = 300; pane < 2400; pane += 7) {
      for (const width of ['narrow', 'medium', 'wide', 40, 66, 95] as const) {
        const { left, size, navDocked, notesDocked } = layout({ pane, width })
        expect(left).toBeGreaterThanOrEqual(navDocked ? 312 : 56)
        expect(left + size).toBeLessThanOrEqual(pane - (notesDocked ? 356 : 80) + 0.001)
      }
    }
  })

  it('gives the margins to the text where the buttons beside it leave too little', () => {
    expect(layout({ pane: 856, hasHeader: true })).toMatchObject({ isSlim: false, size: 720 })
    expect(layout({ pane: 855, hasHeader: true })).toMatchObject({ isSlim: true, size: 720 })
    expect(layout({ pane: 580, hasHeader: true })).toMatchObject({ left: 34, size: 512 })
    expect(layout({ pane: 580, hasHeader: true, nav: 'open', notes: 'open' })).toMatchObject({
      navDocked: false,
      notesDocked: false
    })
    expect(layout({ pane: 580 })).toMatchObject({ isSlim: false, left: 56, size: 444 })
  })

  it('is as wide as its characters, in the middle, when there is room', () => {
    expect(layout({ pane: 2000, width: 'narrow' })).toMatchObject({ left: 640, size: 720 })
    expect(layout({ pane: 2000, width: 'medium', fontSize: 17 })).toMatchObject({ size: 1100 })
  })

  it('keeps the narrow text where it is when a panel opens', () => {
    for (const pane of [900, 1100, 1300, 1500, 1800]) {
      const closed = layout({ pane, width: 'narrow', nav: 'closed', notes: 'closed' })
      const open = layout({ pane, width: 'narrow', nav: 'open', notes: 'open' })
      expect([open.left, open.size]).toEqual([closed.left, closed.size])
    }
  })

  it('leaves no room for notes when there are none, until they are asked for', () => {
    expect(layout({ pane: 1700, hasOpenNotes: false }).notesDocked).toBe(false)
    expect(layout({ pane: 1700, hasOpenNotes: false, notes: 'open' }).notesDocked).toBe(true)
    expect(layout({ pane: 1700, notes: 'closed' }).notesDocked).toBe(false)
  })
})
