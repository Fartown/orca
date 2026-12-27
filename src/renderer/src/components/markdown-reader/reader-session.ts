import { createContext, useContext, useSyncExternalStore } from 'react'
import type { MarkdownReviewNote } from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import type { SourceLines } from '../../../../shared/markdown-reader/note-place'
import type { DiffCommentOwner } from '@/store/slices/diff-comments/diff-comment-owner'
import type { MarkdownTocItem } from '../editor/markdown/navigation/markdown-table-of-contents'
import type { ComparedDocument } from './changes/compare-documents'
import type { MarkdownPositionState } from '../markdown-review-anchor-recovery/review-anchor-position'

/** The notes on a document, and where they are in the view that shows it. */
export type ReaderNotes = {
  owner: DiffCommentOwner
  worktreeId: string
  filePath: string
  content: string
  notes: readonly MarkdownReviewNote[]
  states: ReadonlyMap<string, MarkdownPositionState>
  /** The lines of the block it is drawn on, where the view knows them. */
  linesOf?: (note: DiffComment) => SourceLines | undefined
  /** Sorts notes as they are in the text. */
  orderOf: (note: DiffComment) => readonly number[]
  /** Where the first line of its text is on the screen now; null when it is not drawn. */
  rectOf: (note: DiffComment) => DOMRect | null
  /** All of what a note is on when that has no words to underline: a drawing, a picture, a page. */
  outlineOf: (note: DiffComment) => DOMRect | null
  scrollTo: (note: DiffComment) => void
  /** The one whose words are at a point of the window; where several are, the one on the fewest words. */
  noteAt?: (x: number, y: number) => DiffComment | undefined
  /** Marks the words of one note, or of none. */
  mark: (note: DiffComment | null) => void
  /** Lets the reader select other text for it. */
  startMove: (note: DiffComment) => void
  isMoving: boolean
}

/** The header asks the reader below it to find something. */
export const READER_FIND_EVENT = 'markdown-reader-find'
export const READER_SIDES_EVENT = 'markdown-reader-sides'
export const READER_JUMP_EVENT = 'markdown-reader-jump'

/** What a view of a document, read or edited, gives to the panels around it. */
export type ReaderView = {
  kind: 'preview' | 'rich'
  scroller: HTMLElement
  /** Holds the blocks of the document. */
  body: HTMLElement
  contents: MarkdownTocItem[]
  /** Whether the headings are known: a long document is read by a worker. */
  isRead: boolean
  isLong: boolean
  goToHeading: (id: string) => void
  openFind: () => void
  /** The heading that what is at `top` on the screen is under. */
  headingAt: (top: number) => string | undefined
  /** Null while it is not drawn, or in a closed section. */
  rectOfHeading: (id: string) => DOMRect | null
  headingOfNote: (note: DiffComment) => string | undefined
  notes: ReaderNotes | null
}

export type ReaderSnapshot = {
  view: ReaderView | null
  activeNoteId: string | null
  /** The one that the list of notes is at, while those that wait are listed. */
  listedNoteId: string | null
  /** The panels need the headings of the document, which take a pass over all of it. */
  needsContents: boolean
  /** The document with what changed in it since the last reading; null when that is nothing, or too long to tell. */
  compared: ComparedDocument | null
  /** Which of those changes is shown. */
  shownChange: number | null
  /** The reader went somewhere, so the place it was left at is not offered. */
  isUnderWay: boolean
}

const EMPTY: ReaderSnapshot = {
  view: null,
  activeNoteId: null,
  listedNoteId: null,
  needsContents: false,
  compared: null,
  shownChange: null,
  isUnderWay: false
}

export class ReaderSession {
  private snapshot = EMPTY
  private readonly listeners = new Set<() => void>()
  private showNotes: (id: string) => void = () => {}

  readonly getSnapshot = (): ReaderSnapshot => this.snapshot

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly update = (patch: Partial<ReaderSnapshot>): void => {
    const next = { ...this.snapshot, ...patch }
    if (
      next.view === this.snapshot.view &&
      next.activeNoteId === this.snapshot.activeNoteId &&
      next.listedNoteId === this.snapshot.listedNoteId &&
      next.needsContents === this.snapshot.needsContents &&
      next.compared === this.snapshot.compared &&
      next.shownChange === this.snapshot.shownChange &&
      next.isUnderWay === this.snapshot.isUnderWay
    ) {
      return
    }
    this.snapshot = next
    for (const listener of this.listeners) {
      listener()
    }
  }

  /** The list of notes is not always open: whoever can open it says how. */
  readonly onShowNote = (show: (id: string) => void): (() => void) => {
    this.showNotes = show
    return () => {
      this.showNotes = () => {}
    }
  }

  readonly showNote = (id: string): void => {
    this.update({ activeNoteId: id })
    this.showNotes(id)
  }
}

/** None outside of a reader: a diff, or a document in a chat, has its notes beside the text. */
export const ReaderSessionContext = createContext<ReaderSession | null>(null)

const noSubscription = (): (() => void) => () => {}

export function useIsInReader(): boolean {
  return useContext(ReaderSessionContext) !== null
}

export function useReaderSession(): ReaderSession | null {
  return useContext(ReaderSessionContext)
}

export function useReaderSnapshot<T>(select: (snapshot: ReaderSnapshot) => T): T {
  const session = useContext(ReaderSessionContext)
  return useSyncExternalStore(session?.subscribe ?? noSubscription, () =>
    select(session?.getSnapshot() ?? EMPTY)
  )
}

/** Whether a view should work out its headings: outside of a reader that is up to `isShown`. */
export function useNeedsContents(isShown: boolean): boolean {
  const isInReader = useIsInReader()
  const needsContents = useReaderSnapshot((snapshot) => snapshot.needsContents)
  return isInReader ? needsContents : isShown
}
