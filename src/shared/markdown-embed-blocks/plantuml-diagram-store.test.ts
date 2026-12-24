import { expect, it } from 'vitest'
import {
  createPlantUmlDiagramStore,
  PLANTUML_DEFAULT_ORDER_PRIMER,
  type PlantUmlEngine
} from './plantuml-diagram-store'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

const DRAWING = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"></svg>'
// As @plantuml/core 1.2026.10 draws a syntax error on the third line it was given.
const ERROR_PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 0 413 134" width="413" height="134"><defs/><g>' +
  '<text x="5" y="17" font-size="12" fill="#33FF02">PlantUML version $version$ / $git.commit.id$ [Unknown compile time]</text>' +
  '<text x="6" y="42" font-size="14" fill="#000000">[From textarea (line 3) ]</text>' +
  '<text x="5" y="94" font-size="14" fill="#33FF02">Alice -&gt; Bob: hello</text>' +
  '<text x="5" y="126" font-size="14" fill="#FF0000"> Syntax Error? (Assumed diagram type: sequence)</text>' +
  '</g></svg>'
// As it draws a class diagram in its dark scheme.
const DARK_CANVAS_DRAWING =
  '<svg xmlns="http://www.w3.org/2000/svg" version="1.1" style="background-color:#1B1B1B;" viewBox="0 0 147 363" width="147" height="363"><defs/>' +
  '<rect x="0" y="0" width="147" height="363" fill="#1B1B1B" stroke="none"/><g><rect x="13" y="132" width="117" height="80" fill="#313139"/></g></svg>'

function engineDrawing(pictures: Record<string, string>, calls: string[] = []): PlantUmlEngine {
  return {
    renderToString(lines, onSuccess, onError, options) {
      if (lines === PLANTUML_DEFAULT_ORDER_PRIMER) {
        onSuccess(DRAWING)
        return
      }
      calls.push(`${options?.dark ? 'dark' : 'light'}:${lines.join('|')}`)
      const picture = pictures[lines[1]]
      if (picture) {
        onSuccess(picture)
      } else {
        onError('java.lang.RuntimeException: Diagram too large')
      }
    }
  }
}

it('draws each source once per colour scheme and keeps what the engine said about it', async () => {
  const calls: string[] = []
  const engine = engineDrawing({ 'Alice -> Bob': DRAWING }, calls)
  const store = createPlantUmlDiagramStore(async () => engine)
  let notified = 0
  store.subscribe(() => {
    notified += 1
  })

  store.draw('Alice -> Bob', false)
  store.draw('Alice -> Bob', false)
  store.draw('Alice -> Bob', true)
  store.draw('@startuml\nhuge\n@enduml', false)
  await settle()
  store.draw('Alice -> Bob', false)
  store.draw('@startuml\nhuge\n@enduml', false)
  await settle()

  expect(calls).toEqual([
    'light:@startuml|Alice -> Bob|@enduml',
    'dark:@startuml|Alice -> Bob|@enduml',
    'light:@startuml|huge|@enduml'
  ])
  expect(store.read('Alice -> Bob', false)).toEqual({
    markup: DRAWING,
    size: { width: 120, height: 40 }
  })
  expect(store.read('@startuml\nhuge\n@enduml', false)).toEqual({
    error: 'Diagram too large',
    line: null
  })
  expect(store.read('Alice -> Bob', false)).toBe(store.read('Alice -> Bob', false))
  expect(notified).toBe(3)
})

it('reads the engine’s picture of a syntax error as a message at the fence’s own line', async () => {
  const store = createPlantUmlDiagramStore(async () =>
    engineDrawing({ 'Alice -> Bob: hello': ERROR_PICTURE })
  )

  store.draw('@startuml\nAlice -> Bob: hello\nnot plantuml ::\n@enduml', false)
  // Without markers the engine is given one line more than the fence holds.
  store.draw('Alice -> Bob: hello\nnot plantuml ::', false)
  await settle()

  const message = 'Syntax Error? (Assumed diagram type: sequence)'
  expect(store.read('@startuml\nAlice -> Bob: hello\nnot plantuml ::\n@enduml', false)).toEqual({
    error: message,
    line: 3
  })
  expect(store.read('Alice -> Bob: hello\nnot plantuml ::', false)).toEqual({
    error: message,
    line: 2
  })
})

it('drops the opaque canvas the dark scheme paints behind some diagrams', async () => {
  const store = createPlantUmlDiagramStore(async () =>
    engineDrawing({ 'class Order': DARK_CANVAS_DRAWING })
  )
  store.draw('class Order', true)
  await settle()

  expect(store.read('class Order', true)).toEqual({
    markup:
      '<svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 0 147 363" width="147" height="363"><defs/>' +
      '<g><rect x="13" y="132" width="117" height="80" fill="#313139"/></g></svg>',
    size: { width: 147, height: 363 }
  })
})

it('draws a source as the same kind of diagram whatever was drawn before it', async () => {
  // As @plantuml/core 1.2026.10 picks a type: ten lines or more are first read as the type drawn last.
  let lastType: string | null = null
  const store = createPlantUmlDiagramStore(async () => ({
    renderToString(lines, onSuccess) {
      if (lines.length < 10) {
        lastType = null
      }
      // Arrows alone are valid as a class diagram too; a class declaration is not a sequence.
      lastType = lines.some((line) => line.startsWith('class '))
        ? 'class'
        : (lastType ?? 'sequence')
      onSuccess(`<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9" id="${lastType}"/>`)
    }
  }))
  const steps = Array.from({ length: 12 }, (_, step) => `Alice -> Bob: step ${step}`).join('\n')

  store.draw('class Order\nclass Line\nOrder *-- Line', false)
  await settle()
  store.draw(steps, false)
  await settle()

  expect(store.read(steps, false)).toMatchObject({ markup: expect.stringContaining('"sequence"') })
})

it('loads the engine again after a failed load instead of failing every later diagram', async () => {
  let loads = 0
  const store = createPlantUmlDiagramStore(async () => {
    loads += 1
    if (loads === 1) {
      throw new Error('chunk missing')
    }
    return engineDrawing({ 'Alice -> Bob': DRAWING })
  })

  store.draw('Alice -> Bob', false)
  await settle()
  expect(store.read('Alice -> Bob', false)).toEqual({ error: 'chunk missing', line: null })

  store.draw('Alice -> Bob', false)
  await settle()
  expect(loads).toBe(2)
  expect(store.read('Alice -> Bob', false)).toMatchObject({ size: { width: 120, height: 40 } })
})
