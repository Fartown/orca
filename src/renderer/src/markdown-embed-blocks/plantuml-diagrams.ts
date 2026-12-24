import {
  createPlantUmlDiagramStore,
  type PlantUmlEngine
} from '../../../shared/markdown-embed-blocks/plantuml-diagram-store'

type EngineGlobals = typeof globalThis & {
  Viz?: unknown
  PLANTUML_VIZ?: unknown
  PLANTUML_STDLIB_LOADER?: (
    url: string,
    ok: () => void,
    err: (message: string) => void
  ) => boolean | void
}

// The engine's optional parts; each registers itself on the global object when it runs.
const BUNDLED_PARTS: Record<string, () => Promise<unknown>> = {
  'themes.js': () => import('@plantuml/core/themes.js'),
  'emoji.js': () => import('@plantuml/core/emoji.js'),
  'openiconic.js': () => import('@plantuml/core/openiconic.js')
}

async function loadPlantUmlEngine(): Promise<PlantUmlEngine> {
  const globals = globalThis as EngineGlobals
  const [viz, core] = await Promise.all([
    import('@plantuml/core/viz-global.js'),
    import('@plantuml/core')
  ])
  // A bundled Graphviz attaches itself to its module's exports, where the engine does not look.
  globals.PLANTUML_VIZ ??= globals.Viz ?? ('instance' in viz ? viz : viz.default)
  // Why: the engine otherwise appends script tags that resolve against the app's own page.
  globals.PLANTUML_STDLIB_LOADER = (url, ok, err) => {
    const part = BUNDLED_PARTS[url]
    if (part) {
      part().then(ok, (error: unknown) => err(String(error)))
    } else {
      err(`${url} is not bundled with Orca`)
    }
    return true
  }
  return core
}

/** One engine per window, loaded with the first PlantUML fence it meets. */
export const plantUmlDiagrams = createPlantUmlDiagramStore(loadPlantUmlEngine)
