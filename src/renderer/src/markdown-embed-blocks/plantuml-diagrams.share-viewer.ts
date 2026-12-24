import {
  createPlantUmlDiagramStore,
  type PlantUmlEngine
} from '../../../shared/markdown-embed-blocks/plantuml-diagram-store'
import {
  providePlantUmlExtras,
  registerNoEmojiSprites
} from '../../../shared/markdown-embed-blocks/plantuml-engine-extras'

/** Address of the engine beside the page script, written in by the share page build. */
declare const __ORCA_SHARE_VIEWER_PLANTUML_ENGINE__: string

// Read while the page script runs; afterwards there is no current script to resolve against.
const pageScript =
  document.currentScript instanceof HTMLScriptElement ? document.currentScript.src : ''

/** The share page's engine: its own file, fetched with the document's first plantuml fence. */
export const plantUmlDiagrams = createPlantUmlDiagramStore(async () => {
  providePlantUmlExtras('the shared page', { 'emoji.js': registerNoEmojiSprites })
  const engine: PlantUmlEngine = await import(
    /* @vite-ignore */ new URL(__ORCA_SHARE_VIEWER_PLANTUML_ENGINE__, pageScript).href
  )
  return engine
})
