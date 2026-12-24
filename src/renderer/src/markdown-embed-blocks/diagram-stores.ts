import type { MarkdownDiagramEmbedLanguage } from '../../../shared/markdown-embed-blocks/diagram-embed-language'
import type { DiagramStore } from '../../../shared/markdown-embed-blocks/diagram-store'
import { svgDiagrams } from '../../../shared/markdown-embed-blocks/svg-diagram-store'
import { plantUmlDiagrams } from './plantuml-diagrams'

export const DIAGRAM_STORES: Record<MarkdownDiagramEmbedLanguage, DiagramStore> = {
  svg: svgDiagrams,
  plantuml: plantUmlDiagrams
}
