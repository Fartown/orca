import { BoundedMap } from '../collections/bounded-map'
import { readSvgIntrinsicSize } from '../file-preview/svg-document'
import type { MarkdownDiagramEmbedImage } from './svg-embed-source'

/** The two calls of `@plantuml/core` the store uses; mobile and desktop each load their own copy. */
export type PlantUmlEngine = {
  renderToString(
    lines: string[],
    onSuccess: (svg: string) => void,
    onError: (message: string) => void,
    options?: { dark?: boolean }
  ): void
}

export type PlantUmlDiagram = MarkdownDiagramEmbedImage | { error: string }

/** Feishu exports and most hand-written fences carry the markers; bare bodies get them added. */
export function plantUmlSourceLines(source: string): string[] {
  const lines = source.trim().split(/\r\n|\r|\n/)
  return lines.some((line) => /^\s*@start/i.test(line)) ? lines : ['@startuml', ...lines, '@enduml']
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export type PlantUmlDiagramStore = ReturnType<typeof createPlantUmlDiagramStore>

/** Draws each source once per colour scheme, so a block that remounts shows its diagram at once. */
export function createPlantUmlDiagramStore(loadEngine: () => Promise<PlantUmlEngine>) {
  const drawn = new BoundedMap<string, PlantUmlDiagram>({
    maxEntries: 200,
    maxBytes: 16 * 1024 * 1024,
    sizeOf: (diagram, key) =>
      64 + 2 * (key.length + ('markup' in diagram ? diagram.markup : diagram.error).length)
  })
  // The engine failing to load is not the diagram's fault: shown, but tried again by the next block.
  const loadFailures = new BoundedMap<string, { error: string }>({ maxEntries: 50 })
  const drawing = new Set<string>()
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

  function render(core: PlantUmlEngine, source: string, dark: boolean): Promise<PlantUmlDiagram> {
    return new Promise((resolve) => {
      core.renderToString(
        plantUmlSourceLines(source),
        (svg) => resolve({ markup: svg, size: readSvgIntrinsicSize(svg) }),
        (message) => resolve({ error: message }),
        { dark }
      )
    })
  }

  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** The same object for as long as the result stands, so it can be a store snapshot. */
    read: (source: string, dark: boolean): PlantUmlDiagram | null => {
      const key = keyOf(source, dark)
      return drawn.get(key) ?? loadFailures.get(key) ?? null
    },
    /** Starts drawing unless it is drawn or under way; a block calls it when it mounts. */
    draw: (source: string, dark: boolean): void => {
      const key = keyOf(source, dark)
      if (drawn.has(key) || drawing.has(key)) {
        return
      }
      drawing.add(key)
      engine()
        .then((core) => render(core, source, dark))
        .then(
          (diagram) => {
            loadFailures.delete(key)
            drawn.set(key, diagram)
          },
          (error: unknown) => {
            loadFailures.set(key, { error: errorMessage(error) })
          }
        )
        .finally(() => {
          drawing.delete(key)
          notify()
        })
    }
  }
}
