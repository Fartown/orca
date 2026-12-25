import { useEffect, useMemo, useState, type RefObject } from 'react'
import { revealMarkdownNavigationDetails } from '@/components/editor/markdown/navigation/markdown-navigation-details'
import type { MarkdownTocItem } from '@/components/editor/markdown/navigation/markdown-table-of-contents'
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
import type { SharePlace } from './use-share-place'

export type ShareCommentList = {
  groups: ShareCommentGroups
  placements: ShareCommentPlacements
  /** Those that wait, by the heading they are under. */
  counts: ReadonlyMap<string, number>
  tab: NoteGroup
  setTab: (tab: NoteGroup) => void
  /** The one that is chosen in the tab that is shown. */
  current: ArtifactShareComment | undefined
  /** Chooses it and goes to its text. */
  select: (comment: ArtifactShareComment) => void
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
  const goToText = ({ id }: ArtifactShareComment, isSheetOpen: boolean): void => {
    const element = shareCommentPlacementElement(placements.get(id))
    if (element instanceof HTMLElement) {
      revealMarkdownNavigationDetails(element)
    }
    goTo(() => {
      const view = scroller.current
      const rects = shareCommentRects(placements.get(id))
      const first = rects[0]
      const last = rects.at(-1)
      if (!view || !first || !last) {
        return null
      }
      // The sheet of a phone covers the lower part of the text.
      const height = view.clientHeight * (isSheetOpen ? 0.4 : 1)
      const middle = (first.top + last.bottom) / 2 - view.getBoundingClientRect().top
      return view.scrollTop + middle - height / 2
    })
  }
  const select = (comment: ArtifactShareComment): void => {
    setCurrentId(comment.id)
    goToText(comment, isPhone)
  }
  return {
    groups,
    placements,
    counts,
    tab,
    setTab,
    current,
    select,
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
