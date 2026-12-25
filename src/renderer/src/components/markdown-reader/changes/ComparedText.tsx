import { useMemo, useSyncExternalStore } from 'react'
import type { Root } from 'hast'
import type { Components } from 'react-markdown'
import {
  isPierreHighlightsReady,
  subscribePierreHighlightsReady
} from '@/lib/syntax-highlighting/pierre-highlights-loader'
import { KeptTree } from '@/markdown-embed-blocks/KeptMarkdown'
import { expandMarkdown } from './compare-markdown'

/** A document with what changed in it. */
export function ComparedText({
  tree,
  components
}: {
  tree: Root
  components: Components
}): React.JSX.Element {
  const isHighlighted = useSyncExternalStore(
    subscribePierreHighlightsReady,
    isPierreHighlightsReady,
    isPierreHighlightsReady
  )
  // Drawn again once code can have its colors.
  return <Expanded key={isHighlighted ? 'colored' : 'plain'} tree={tree} components={components} />
}

function Expanded({ tree, components }: { tree: Root; components: Components }): React.JSX.Element {
  const expanded = useMemo(() => expandMarkdown(tree), [tree])
  return <KeptTree tree={expanded} components={components} />
}
