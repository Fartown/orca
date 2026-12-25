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
    nav: 'auto',
    notes: 'auto',
    ...over
  })

describe('readingLayout', () => {
  it('has both panels beside the text from 1184px, and only the left one from 900px', () => {
    expect(layout({ pane: 1184 })).toMatchObject({ navDocked: true, notesDocked: true, size: 536 })
    expect(layout({ pane: 1183 })).toMatchObject({ navDocked: true, notesDocked: false })
    expect(layout({ pane: 900 })).toMatchObject({ navDocked: true, notesDocked: false, size: 536 })
    expect(layout({ pane: 899 })).toMatchObject({ navDocked: false, navFits: false })
  })

  it('never puts the text under a docked panel', () => {
    for (let pane = 300; pane < 2400; pane += 7) {
      for (const width of ['narrow', 'medium', 'wide'] as const) {
        const { left, size, navDocked, notesDocked } = layout({ pane, width })
        expect(left).toBeGreaterThanOrEqual(navDocked ? 300 : 56)
        expect(left + size).toBeLessThanOrEqual(pane - (notesDocked ? 348 : 64) + 0.001)
      }
    }
  })

  it('is as wide as its characters, in the middle, when there is room', () => {
    expect(layout({ pane: 2000, width: 'narrow' })).toMatchObject({ left: 640, size: 720 })
    expect(layout({ pane: 2000, width: 'medium', fontSize: 17 })).toMatchObject({ size: 1088 })
  })

  it('leaves no room for notes when there are none, until they are asked for', () => {
    expect(layout({ hasOpenNotes: false }).notesDocked).toBe(false)
    expect(layout({ hasOpenNotes: false, notes: 'open' }).notesDocked).toBe(true)
    expect(layout({ notes: 'closed' }).notesDocked).toBe(false)
  })
})
