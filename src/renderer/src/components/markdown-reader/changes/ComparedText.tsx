import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { Root, RootContent } from 'hast'
import type { Components } from 'react-markdown'
import {
  ensurePierreHighlightsLoaded,
  isPierreHighlightsReady,
  subscribePierreHighlightsReady
} from '@/lib/syntax-highlighting/pierre-highlights-loader'
import { KeptTree } from '@/markdown-embed-blocks/KeptMarkdown'
import { expandMarkdown } from './compare-markdown'

const hasCode = (node: Root | RootContent): boolean =>
  'children' in node &&
  (('tagName' in node && node.tagName === 'pre') || node.children.some(hasCode))
const never = (): (() => void) => () => {}

/** A document as a tree, such as one with what changed in it. What stays the same in the next one is kept. */
export function ComparedText({
  tree,
  components
}: {
  tree: Root
  components: Components
}): React.JSX.Element {
  const needsColors = useMemo(() => hasCode(tree), [tree])
  const isColored = useSyncExternalStore(
    needsColors ? subscribePierreHighlightsReady : never,
    isPierreHighlightsReady,
    isPierreHighlightsReady
  )
  useEffect(() => {
    if (needsColors) {
      // Without them the code is still there to read.
      void ensurePierreHighlightsLoaded().catch(() => undefined)
    }
  }, [needsColors])
  const expanded = useMemo(
    () => expandMarkdown(tree, { withColors: isColored || !needsColors }),
    [tree, isColored, needsColors]
  )
  return <KeptTree tree={expanded} components={components} />
}
