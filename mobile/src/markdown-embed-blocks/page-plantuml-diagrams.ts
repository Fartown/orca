import type {
  PlantUmlDiagram,
  PlantUmlDiagramStore
} from '../../../src/shared/markdown-embed-blocks/plantuml-diagram-store'

// Native renders have no document for the engine to draw in; without a reason to give, a fence
// stays as its source.
const UNDRAWABLE: PlantUmlDiagram = { error: '', line: null }

export const pagePlantUmlDiagrams: PlantUmlDiagramStore = {
  subscribe: () => () => false,
  read: () => UNDRAWABLE,
  draw: () => {}
}
