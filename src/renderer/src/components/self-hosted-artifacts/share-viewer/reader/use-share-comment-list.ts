import { useEffect, useMemo, useState, type RefObject } from 'react'
import { revealMarkdownNavigationDetails } from '@/components/editor/markdown/navigation/markdown-navigation-details'
import type { MarkdownTocItem } from '@/components/editor/markdown/navigation/markdown-table-of-contents'
import { flash } from '@/components/markdown-reader/layout/flash'
import type { NoteGroup } from '@/components/markdown-reader/notes/notes-in-order'
import type { ArtifactShareComment } from '../../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import {
  shareCommentPlacementElement,
  shareCommentRects,
  useShareCommentPlacements,
  type ShareCommentPlacements
} from '../ShareCommentPlacements'
import { useShareComments } from '../share-viewer-comments-state'
import {
  countByHeading,
  groupShareComments,
  shareCommentGroup,
  type ShareCommentGroups
} from './share-comment-groups'
import { revealSideways } from '@/components/markdown-reader/headings-on-screen'
import { isInSight, topToReveal } from './reveal-text'
import type { SharePlace } from './use-share-place'

/** How much of the window is above the sheet of a phone. */
const SHEET_LEAVES = 0.4

export type ShareCommentList = {
  groups: ShareCommentGroups
  placements: ShareCommentPlacements
  /** Those that wait, by the heading they are under. */
  counts: ReadonlyMap<string, number>
  tab: NoteGroup
  setTab: (tab: NoteGroup) => void
  /** The one that is chosen in the tab that is shown. */
  current: ArtifactShareComment | undefined
  /** The one that somebody chose, which `current` is not when it is only the first. */
  chosenId: string | undefined
  /** Chooses it and goes to its text. */
  select: (comment: ArtifactShareComment) => void
  /** Chooses it where it is now, and leaves the page as it is. */
  choose: (comment: ArtifactShareComment) => void
  /** Chooses it in the tab that is shown. */
  chooseHere: (comment: ArtifactShareComment) => void
  /** Chooses it from the text, and opens the list at it. */
  show: (comment: ArtifactShareComment) => void
  /** The next one after `current` when the j key is pressed, or the one before. */
  step: (by: 1 | -1) => void
  move: (comment: ArtifactShareComment) => void
}

export function useShareCommentList({
  headings,
  scroller,
  body,
  isPhone,
  goTo,
  openPanel
}: {
  headings: readonly MarkdownTocItem[]
  scroller: RefObject<HTMLElement | null>
  body: RefObject<HTMLElement | null>
  isPhone: boolean
  goTo: SharePlace['goTo']
  openPanel: () => void
}): ShareCommentList {
  const { comments, moveComment } = useShareComments()
  const placements = useShareCommentPlacements()
  const [tab, setTab] = useState<NoteGroup>('open')
  const [currentId, setCurrentId] = useState<string>()
  const groups = useMemo(() => groupShareComments(comments, placements), [comments, placements])
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(new Map())
  useEffect(() => {
    const ids = new Set(headings.map(({ id }) => id))
    const elements = [
      ...(body.current?.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6') ?? [])
    ].filter(({ id }) => ids.has(id))
    setCounts(countByHeading(groups.open, placements, elements))
  }, [body, headings, groups, placements])

  const shown = groups[tab]
  const current = shown.find(({ id }) => id === currentId) ?? shown[0]
  const goToText = ({ id }: ArtifactShareComment, isPicked = false): void => {
    const placement = placements.get(id)
    const element = shareCommentPlacementElement(placement)
    if (element instanceof HTMLElement) {
      revealMarkdownNavigationDetails(element)
    }
    revealSideways(element, shareCommentRects(placement))
    // Text that was picked itself stays, unless the sheet of a phone is going to cover it.
    if (!isPicked || !isInSight(shareCommentRects(placement), SHEET_LEAVES)) {
      goTo(() => {
        const [first] = shareCommentRects(placements.get(id))
        return scroller.current && first ? topToReveal(scroller.current, first) : null
      })
    }
    // Its words were changed, so no line shows where it is now.
    if (placement?.kind === 'unresolved' && placement.anchorRanges?.length) {
      flash(placement.block ?? element)
    }
  }
  const select = (comment: ArtifactShareComment): void => {
    setCurrentId(comment.id)
    goToText(comment)
  }
  return {
    groups,
    placements,
    counts,
    tab,
    setTab,
    current,
    chosenId: currentId,
    select,
    chooseHere: ({ id }) => setCurrentId(id),
    choose: (comment) => {
      setTab(comment.resolvedAt ? 'resolved' : 'open')
      setCurrentId(comment.id)
    },
    show: (comment) => {
      setTab(shareCommentGroup(comment, placements.get(comment.id)))
      setCurrentId(comment.id)
      openPanel()
      if (isPhone) {
        goToText(comment, true)
      }
    },
    step: (by) => {
      const next = current && shown[shown.indexOf(current) + by]
      if (next) {
        select(next)
      }
    },
    move: (comment) => {
      window.getSelection()?.removeAllRanges()
      moveComment(comment)
    }
  }
}
