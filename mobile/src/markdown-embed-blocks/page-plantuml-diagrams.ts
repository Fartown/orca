import type { PlantUmlDiagramStore } from '../../../src/shared/markdown-embed-blocks/plantuml-diagram-store'

// Native renders have no document for the engine to draw in; its fences stay as source.
export const pagePlantUmlDiagrams: PlantUmlDiagramStore = {
  subscribe: () => () => false,
  read: () => null,
  draw: () => {}
}
