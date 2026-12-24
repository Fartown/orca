import type React from 'react'
import { useMemo } from 'react'
import { readSvgIntrinsicSize } from '../../../shared/file-preview/svg-document'
import { BoardBlock } from './BoardBlock'

/** A drawn Mermaid diagram as a board. */
export function MermaidBoard({ svg, source }: { svg: string; source: string }): React.JSX.Element {
  const size = useMemo(() => readSvgIntrinsicSize(svg) ?? { width: 300, height: 150 }, [svg])
  return <BoardBlock markup={svg} size={size} title="Mermaid" source={source} mermaid />
}
