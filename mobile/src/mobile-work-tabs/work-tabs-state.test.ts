import { describe, expect, it } from 'vitest'
import { showsWorkTabs, withVisitedTab } from './work-tabs-state'

describe('work tabs state', () => {
  it('keeps a visited tab mounted and adds a new one once', () => {
    const first = withVisitedTab(new Set(), 'sessions')
    const second = withVisitedTab(first, 'tasks')
    expect([...second]).toEqual(['sessions', 'tasks'])
    expect(withVisitedTab(second, 'tasks')).toBe(second)
  })

  it('shows tabs only once a paired desktop is known', () => {
    expect(showsWorkTabs({ loaded: false, hostCount: 2 })).toBe(false)
    expect(showsWorkTabs({ loaded: true, hostCount: 0 })).toBe(false)
    expect(showsWorkTabs({ loaded: true, hostCount: 1 })).toBe(true)
  })
})
