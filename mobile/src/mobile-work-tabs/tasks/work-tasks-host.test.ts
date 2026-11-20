import { describe, expect, it } from 'vitest'
import { pickWorkTasksHost } from './work-tasks-host'

describe('tasks tab desktop choice', () => {
  it('keeps the chosen desktop even while it is out of contact', () => {
    expect(pickWorkTasksHost({ current: 'a', remembered: 'b', connectedIds: ['b'] })).toEqual({
      kind: 'use',
      hostId: 'a'
    })
  })

  it('takes the remembered desktop back once it is connected', () => {
    expect(pickWorkTasksHost({ current: null, remembered: 'b', connectedIds: ['a', 'b'] })).toEqual(
      { kind: 'use', hostId: 'b' }
    )
  })

  it('uses a sole connected desktop and asks among several', () => {
    expect(pickWorkTasksHost({ current: null, remembered: null, connectedIds: ['a'] })).toEqual({
      kind: 'use',
      hostId: 'a'
    })
    expect(
      pickWorkTasksHost({ current: null, remembered: 'gone', connectedIds: ['a', 'b'] })
    ).toEqual({ kind: 'ask' })
    expect(pickWorkTasksHost({ current: null, remembered: null, connectedIds: [] })).toEqual({
      kind: 'none'
    })
  })
})
