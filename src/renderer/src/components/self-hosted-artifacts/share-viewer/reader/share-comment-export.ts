import type { WrittenComment } from '@/components/markdown-reader/notes/comments-text'
import { noteLinesIn } from '../../../../../../shared/markdown-reader/note-lines'
import type { DrawnLines } from '../../../../../../shared/markdown-reader/note-place'
import type { ArtifactShareComment } from '../../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { readShareCommentBlockRange, SHARE_COMMENT_BLOCK_SELECTOR } from '../share-comment-blocks'
import type { ShareCommentPlacements } from '../ShareCommentPlacements'

type Placement = NonNullable<ReturnType<ShareCommentPlacements['get']>>

/** The lines of the blocks that a comment is drawn on. */
function drawnLines(placement: Placement | undefined): DrawnLines | null {
  if (!placement || placement.kind === 'unresolved') {
    return null
  }
  const end = placement.kind === 'text' ? placement.ranges.at(-1)?.endContainer.parentElement : null
  const last = end?.closest<HTMLElement>(SHARE_COMMENT_BLOCK_SELECTOR) ?? placement.block
  return {
    startLine: readShareCommentBlockRange(placement.block).startLine,
    endLine: readShareCommentBlockRange(last).endLine,
    isEdited: placement.kind === 'text' && placement.isEdited
  }
}

/** Comments as they are copied, with the lines of `markdown` that each is on now. */
export function writtenComments(
  markdown: string,
  placements: ShareCommentPlacements
): (comment: ArtifactShareComment) => WrittenComment {
  const linesOf = noteLinesIn(markdown)
  return ({ id, quote, body, replies, startLine, endLine, anchorContext }) => {
    const { markdown: evidence, prefix, suffix, heading } = anchorContext ?? {}
    const anchor = evidence && { ...evidence, prefix, suffix, heading }
    const drawn = drawnLines(placements.get(id))
    return {
      id,
      quote,
      body,
      replies,
      lines: linesOf({ startLine, endLine, quote, anchor }, drawn)
    }
  }
}

export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
