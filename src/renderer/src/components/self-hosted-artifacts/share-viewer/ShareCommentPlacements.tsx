import React, { useContext, useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import {
  placeShareComment,
  ShareCommentPage,
  type ShareCommentPlacement
} from './share-comment-anchors'
import { useShareComments } from './share-viewer-comments-state'

export const SHARE_DRAFT_PLACEMENT_ID = 'draft'

export type ShareCommentPlacements = ReadonlyMap<string, ShareCommentPlacement>

const ShareCommentPlacementsContext = React.createContext<ShareCommentPlacements>(new Map())

/**
 * Places every comment and the draft once per layout, so underlines, bubbles and the list
 * never disagree about where a comment is.
 */
export function ShareCommentPlacementsProvider({
  bodyRef,
  revision,
  children
}: {
  bodyRef: RefObject<HTMLDivElement | null>
  /** Another one when the text was drawn anew. */
  revision: number
  children: React.ReactNode
}): React.JSX.Element {
  const { available, comments, draft } = useShareComments()
  const [placements, setPlacements] = useState<ShareCommentPlacements>(() => new Map())
  const [layoutRevision, setLayoutRevision] = useState(0)

  // Why: images, fonts, diagrams, the panels and folded sections move text after first paint.
  useEffect(() => {
    const body = bodyRef.current
    if (!body) {
      return
    }
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setLayoutRevision((revision) => revision + 1))
    })
    // Why border-box: on wide viewports prose width stays capped at 60em while TOC/window resizes shift padding.
    observer.observe(body, { box: 'border-box' })
    const onToggle = (): void => setLayoutRevision((revision) => revision + 1)
    body.addEventListener('toggle', onToggle, true)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      body.removeEventListener('toggle', onToggle, true)
    }
  }, [bodyRef])

  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body || !available) {
      setPlacements(new Map())
      return
    }
    // Before the text is there nothing can be said about where a comment is.
    if (body.querySelector('.share-preparing')) {
      return
    }
    const page = new ShareCommentPage(body)
    const next = new Map<string, ShareCommentPlacement>()
    for (const comment of comments) {
      next.set(
        comment.id,
        placeShareComment(page, {
          range: comment,
          quote: comment.quote,
          anchorContext: comment.anchorContext
        })
      )
    }
    if (draft) {
      next.set(SHARE_DRAFT_PLACEMENT_ID, placeShareComment(page, draft))
    }
    setPlacements(next)
  }, [available, bodyRef, comments, draft, revision, layoutRevision])

  return (
    <ShareCommentPlacementsContext.Provider value={placements}>
      {children}
    </ShareCommentPlacementsContext.Provider>
  )
}

export function useShareCommentPlacements(): ShareCommentPlacements {
  return useContext(ShareCommentPlacementsContext)
}

/** The element a placed comment is about: its first matched range, or its anchor/fallback block. */
export function shareCommentPlacementElement(
  placement: ShareCommentPlacement | undefined
): Element | null {
  if (!placement) {
    return null
  }
  if (placement.kind === 'block') {
    return placement.block
  }
  const firstRange = placement.kind === 'text' ? placement.ranges[0] : placement.anchorRanges?.[0]
  const node = firstRange?.startContainer
  if (node) {
    if (node instanceof HTMLElement) {
      return node
    }
    return node.parentElement instanceof HTMLElement ? node.parentElement : placement.block
  }
  return placement.block
}

/** A folded `<details>` hides its text; the comment then belongs to its summary line. */
export function shareCommentFoldedSummary(element: Element | null): HTMLElement | null {
  const folded = element?.closest('details:not([open])')
  return folded?.querySelector<HTMLElement>(':scope > summary') ?? null
}

/** Where what a comment is about starts, to sort by and to find its heading; null when it is gone. */
export function shareCommentStart(placement: ShareCommentPlacement | undefined): Node | null {
  const node = shareCommentPlacementElement(placement)
  const range =
    placement?.kind === 'text'
      ? placement.ranges[0]
      : placement?.kind === 'unresolved'
        ? placement.anchorRanges?.[0]
        : undefined
  const start = range?.startContainer ?? node
  return start?.isConnected ? start : null
}

/** The lines on the screen that a comment is about, or its block. */
export function shareCommentRects(placement: ShareCommentPlacement | undefined): DOMRect[] {
  const element = shareCommentPlacementElement(placement)
  if (!placement || !element?.isConnected) {
    return []
  }
  const folded = shareCommentFoldedSummary(element)
  if (folded) {
    return [folded.getBoundingClientRect()]
  }
  const ranges =
    placement.kind === 'text'
      ? placement.ranges
      : placement.kind === 'unresolved'
        ? placement.anchorRanges
        : undefined
  const lines = (ranges ?? [])
    .flatMap((range) => [...range.getClientRects()])
    .filter(({ width }) => width > 0)
  return lines.length > 0 ? lines : [element.getBoundingClientRect()]
}
