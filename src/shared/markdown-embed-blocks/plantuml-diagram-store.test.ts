import { expect, it } from 'vitest'
import {
  createPlantUmlDiagramStore,
  plantUmlSourceLines,
  type PlantUmlEngine
} from './plantuml-diagram-store'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

it('wraps a fence that has no start marker and leaves one that names its diagram kind', () => {
  expect(plantUmlSourceLines('Alice -> Bob')).toEqual(['@startuml', 'Alice -> Bob', '@enduml'])
  expect(plantUmlSourceLines('@startmindmap\n* root\n@endmindmap')).toEqual([
    '@startmindmap',
    '* root',
    '@endmindmap'
  ])
})

it('draws each source once per colour scheme and keeps an engine error with its source', async () => {
  const calls: string[] = []
  const engine: PlantUmlEngine = {
    renderToString(lines, onSuccess, onError, options) {
      calls.push(`${options?.dark ? 'dark' : 'light'}:${lines[1]}`)
      if (lines[1] === 'broken') {
        onError('Syntax error at line 1')
      } else {
        onSuccess('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"></svg>')
      }
    }
  }
  const store = createPlantUmlDiagramStore(async () => engine)
  let notified = 0
  store.subscribe(() => {
    notified += 1
  })

  store.draw('Alice -> Bob', false)
  store.draw('Alice -> Bob', false)
  store.draw('Alice -> Bob', true)
  store.draw('broken', false)
  await settle()
  store.draw('Alice -> Bob', false)
  store.draw('broken', false)
  await settle()

  expect(calls).toEqual(['light:Alice -> Bob', 'dark:Alice -> Bob', 'light:broken'])
  expect(store.read('Alice -> Bob', false)).toEqual({
    markup: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"></svg>',
    size: { width: 120, height: 40 }
  })
  expect(store.read('broken', false)).toEqual({ error: 'Syntax error at line 1' })
  expect(store.read('Alice -> Bob', false)).toBe(store.read('Alice -> Bob', false))
  expect(notified).toBe(3)
})

it('loads the engine again after a failed load instead of failing every later diagram', async () => {
  let loads = 0
  const store = createPlantUmlDiagramStore(async () => {
    loads += 1
    if (loads === 1) {
      throw new Error('chunk missing')
    }
    return {
      renderToString: (_lines, onSuccess) =>
        onSuccess('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>')
    }
  })

  store.draw('Alice -> Bob', false)
  await settle()
  expect(store.read('Alice -> Bob', false)).toEqual({ error: 'chunk missing' })

  store.draw('Alice -> Bob', false)
  await settle()
  expect(loads).toBe(2)
  expect(store.read('Alice -> Bob', false)).toMatchObject({ size: { width: 10, height: 10 } })
})
