import {
  createPlantUmlDiagramStore,
  type PlantUmlEngine
} from '../../../shared/markdown-embed-blocks/plantuml-diagram-store'
import { providePlantUmlExtras } from '../../../shared/markdown-embed-blocks/plantuml-engine-extras'

type EngineGlobals = typeof globalThis & { Viz?: unknown; PLANTUML_VIZ?: unknown }

async function loadPlantUmlEngine(): Promise<PlantUmlEngine> {
  const globals = globalThis as EngineGlobals
  const [viz, core] = await Promise.all([
    import('@plantuml/core/viz-global.js'),
    import('@plantuml/core')
  ])
  // A bundled Graphviz attaches itself to its module's exports, where the engine does not look.
  globals.PLANTUML_VIZ ??= globals.Viz ?? ('instance' in viz ? viz : viz.default)
  providePlantUmlExtras('the Orca app', {
    'themes.js': () => import('@plantuml/core/themes.js'),
    'emoji.js': () => import('@plantuml/core/emoji.js'),
    'openiconic.js': () => import('@plantuml/core/openiconic.js')
  })
  return core
}

/** One engine per window, loaded with the first PlantUML fence it meets. */
export const plantUmlDiagrams = createPlantUmlDiagramStore(loadPlantUmlEngine)
