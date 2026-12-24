import type {
  DiagramStore,
  DrawnDiagram
} from '../../../src/shared/markdown-embed-blocks/diagram-store'

// Native renders have no document for the engine to draw in; without a reason to give, a fence
// stays as its source.
const UNDRAWABLE: DrawnDiagram = { error: '', line: null }

export const pagePlantUmlDiagrams: DiagramStore = {
  subscribe: () => () => undefined,
  read: () => UNDRAWABLE,
  draw: async () => UNDRAWABLE
}
