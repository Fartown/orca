import { BoundedMap } from '../collections/bounded-map'
import { readSvgIntrinsicSize } from '../file-preview/svg-document'
import type { DiagramStore, DrawnDiagram } from './diagram-store'
import { readPlantUmlEngineOutput } from './plantuml-engine-output'
import { readableDiagram } from './readable-diagram'

/** The call of `@plantuml/core` the store uses; mobile and desktop each load their own copy. */
export type PlantUmlEngine = {
  renderToString(
    lines: string[],
    onSuccess: (svg: string) => void,
    onError: (message: string) => void,
    options?: { dark?: boolean }
  ): void
}

/** Feishu exports and most hand-written fences carry the markers; bare bodies get them added. */
export function plantUmlSourceLines(source: string): { lines: string[]; markersAdded: boolean } {
  const lines = source.trim().split(/\r\n|\r|\n/)
  return lines.some((line) => /^\s*@start/i.test(line))
    ? { lines, markersAdded: false }
    : { lines: ['@startuml', ...lines, '@enduml'], markersAdded: true }
}

/**
 * The engine (1.2026.10) reads a source of ten lines or more as the kind of diagram it drew last
 * before trying its own order, so arrows drawn after a class diagram come out as classes. A short
 * sequence diagram first puts it back on that order. Later engines take `freshDiagramType` instead.
 */
export const PLANTUML_DEFAULT_ORDER_PRIMER = ['@startuml', 'a -> b', '@enduml']

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function ignoreOutput(): void {}

/** Draws each source once per colour scheme, so a block that remounts shows its diagram at once. */
export function createPlantUmlDiagramStore(
  loadEngine: () => Promise<PlantUmlEngine>
): DiagramStore {
  const drawn = new BoundedMap<string, DrawnDiagram>({
    maxEntries: 200,
    maxBytes: 16 * 1024 * 1024,
    sizeOf: (diagram, key) =>
      64 + 2 * (key.length + ('markup' in diagram ? diagram.markup : diagram.error).length)
  })
  // The engine failing to load is not the diagram's fault: shown, but tried again by the next block.
  const loadFailures = new BoundedMap<string, { error: string; line: null }>({ maxEntries: 50 })
  const drawing = new Map<string, Promise<DrawnDiagram>>()
  const listeners = new Set<() => void>()
  let enginePromise: Promise<PlantUmlEngine> | null = null

  const keyOf = (source: string, dark: boolean): string => `${dark ? 'd' : 'l'}:${source}`
  const notify = (): void => listeners.forEach((listener) => listener())

  function engine(): Promise<PlantUmlEngine> {
    enginePromise ??= loadEngine().catch((error: unknown) => {
      enginePromise = null
      throw error
    })
    return enginePromise
  }

  function render(core: PlantUmlEngine, source: string, dark: boolean): Promise<DrawnDiagram> {
    const { lines, markersAdded } = plantUmlSourceLines(source)
    return new Promise((resolve) => {
      // The engine draws in the order it is asked, so nothing comes between these two.
      core.renderToString(PLANTUML_DEFAULT_ORDER_PRIMER, ignoreOutput, ignoreOutput)
      core.renderToString(
        lines,
        (svg) => {
          const output = readPlantUmlEngineOutput(svg, dark)
          if ('markup' in output) {
            resolve({ markup: output.markup, size: readSvgIntrinsicSize(output.markup) })
          } else {
            // The engine counts the start marker this store put in front of the fence's first line.
            const line = output.line === null ? null : output.line - (markersAdded ? 1 : 0)
            resolve({ error: output.error, line: line !== null && line >= 1 ? line : null })
          }
        },
        // The engine is compiled from Java and names the exception's class before its message.
        (message) =>
          resolve({
            error: message.replace(/^(?:\w+\.)+\w+(?:Exception|Error): /, ''),
            line: null
          }),
        { dark }
      )
    })
  }

  async function readableRender(source: string, dark: boolean): Promise<DrawnDiagram> {
    const core = await engine()
    const diagram = await render(core, source, dark)
    if ('error' in diagram) {
      return diagram
    }
    // The engine's dark scheme writes white over the light fills a source sets itself.
    return readableDiagram(diagram, dark, async () => {
      const other = await render(core, source, !dark)
      return 'markup' in other ? other : null
    })
  }

  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    read: (source, dark) => {
      const key = keyOf(source, dark)
      return drawn.get(key) ?? loadFailures.get(key) ?? null
    },
    draw: (source, dark) => {
      const key = keyOf(source, dark)
      const known = drawn.get(key) ?? drawing.get(key)
      if (known) {
        return Promise.resolve(known)
      }
      const result = readableRender(source, dark)
        .then(
          (diagram) => {
            loadFailures.delete(key)
            drawn.set(key, diagram)
            return diagram
          },
          (error: unknown) => {
            const failure = { error: errorMessage(error), line: null }
            loadFailures.set(key, failure)
            return failure
          }
        )
        .finally(() => {
          drawing.delete(key)
          notify()
        })
      drawing.set(key, result)
      return result
    }
  }
}
