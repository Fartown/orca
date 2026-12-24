import { createPlantUmlDiagramStore } from '../../../src/shared/markdown-embed-blocks/plantuml-diagram-store'
import {
  providePlantUmlExtras,
  registerNoEmojiSprites
} from '../../../src/shared/markdown-embed-blocks/plantuml-engine-extras'

/** The phone page's engine, loaded with its first plantuml fence. */
export const pagePlantUmlDiagrams = createPlantUmlDiagramStore(async () => {
  providePlantUmlExtras('the Orca phone page', { 'emoji.js': registerNoEmojiSprites })
  return import('./page-plantuml-engine')
})
