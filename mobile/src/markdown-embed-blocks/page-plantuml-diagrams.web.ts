import { createPlantUmlDiagramStore } from '../../../src/shared/markdown-embed-blocks/plantuml-diagram-store'

type EngineGlobals = typeof globalThis & {
  PLANTUML_STDLIB_LOADER?: (url: string, ok: () => void, err: (message: string) => void) => boolean
}

// The engine is one module that loads with the page's first plantuml fence. Graphviz, the theme
// and icon sets stay out of the page: the engine lays out with its own fallback and says which
// extra a diagram asked for.
export const pagePlantUmlDiagrams = createPlantUmlDiagramStore(async () => {
  // Why: the engine otherwise appends script tags for its extras, which the page does not ship.
  ;(globalThis as EngineGlobals).PLANTUML_STDLIB_LOADER = (url, _ok, err) => {
    err(`${url} is not part of the Orca phone page`)
    return true
  }
  return import('@plantuml/core')
})
