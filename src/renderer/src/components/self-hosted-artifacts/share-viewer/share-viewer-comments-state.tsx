import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createCommentEditor } from './ReviewCommentComposer'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import type {
  ArtifactShareComment,
  ArtifactShareCommentAnchorContext,
  ArtifactShareThreadChange
} from '../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import {
  changeShareThread,
  deleteShareComment,
  editShareComment,
  fetchShareComments,
  postShareComment,
  type ShareCommentPostError
} from './share-viewer-comments-client'

export type ShareCommentRange = { startLine: number; endLine: number }

/** A comment being written, as the app's review notes record one: its lines, text and optional context. */
export type ShareCommentDraft = {
  range: ShareCommentRange
  quote?: string
  anchorContext?: ArtifactShareCommentAnchorContext
  /** Opened from a block's add button rather than a text selection; never sent. */
  wholeBlock?: boolean
}

export type ShareCommentsState = {
  /** False while loading and when the server cannot take comments; blocks then render bare. */
  available: boolean
  comments: ArtifactShareComment[]
  moving: ArtifactShareComment | null
  moveComment: (comment: ArtifactShareComment) => void
  draft: ShareCommentDraft | null
  editor?: ReturnType<typeof createCommentEditor>
  startDraft: (draft: ShareCommentDraft) => void
  cancelDraft: () => void
  /** Drops where the comment would go, and lets the reader choose again. */
  chooseAgain: () => void
  submit: (
    body: string,
    target?: ShareCommentDraft,
    operation?: string
  ) => Promise<ShareCommentPostError | ArtifactShareComment>
  /** A share link carries no identity, so every reader may edit or delete every comment. */
  editComment: (
    id: string,
    body: string,
    version: string,
    position?: ShareCommentDraft
  ) => Promise<boolean>
  deleteComment: (id: string, version: string) => Promise<boolean>
  changeThread: (ids: readonly string[], change: ArtifactShareThreadChange) => Promise<boolean>
  /** Whether the comments were asked for and did not come. */
  hasFailed: boolean
  reload: () => void
}

const ShareCommentsContext = React.createContext<ShareCommentsState | null>(null)

async function trackWrite<T>(
  epoch: React.RefObject<number>,
  pending: React.RefObject<number>,
  request: () => Promise<T>
): Promise<T> {
  epoch.current++
  pending.current++
  try {
    return await request()
  } finally {
    pending.current--
    epoch.current++
  }
}

export function ShareCommentsProvider({
  children,
  sourceVersion,
  changedAt,
  html = false
}: {
  sourceVersion?: string
  /** Another one when someone wrote, answered or resolved a comment. */
  changedAt?: number
  html?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const [available, setAvailable] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [comments, setComments] = useState<ArtifactShareComment[]>([])
  const [moving, moveComment] = useState<ArtifactShareComment | null>(null)
  const [composition, setComposition] = useState<{
    target: ShareCommentDraft
    editor: ReturnType<typeof createCommentEditor>
  } | null>(null)
  const draft = composition?.target ?? null

  const epoch = useRef(0)
  const pending = useRef(0)
  const write = useCallback(
    <T,>(request: () => Promise<T>) => trackWrite(epoch, pending, request),
    []
  )

  // Why also on return to the tab: other readers comment meanwhile, and an older Orca does not say when.
  useEffect(() => {
    let cancelled = false
    const load = (): void => {
      if (pending.current) {
        return
      }
      const generation = ++epoch.current
      void fetchShareComments(html).then((loaded) => {
        if (cancelled || generation !== epoch.current) {
          return
        }
        setHasFailed(loaded === null || loaded === 'failed')
        if (loaded === 'failed') {
          // One can still be written, and is sent once the computer answers.
          setAvailable(true)
        } else if (loaded) {
          // A remote deletion must not unmount an edit in progress.
          const editing = new Set(
            [
              ...document.querySelectorAll(
                '[data-html-comment] textarea, [data-share-comment-id] textarea'
              )
            ].map(
              (node) =>
                node.closest('[data-html-comment]')?.getAttribute('data-html-comment') ??
                node.closest('[data-share-comment-id]')?.getAttribute('data-share-comment-id')
            )
          )
          setComments((current) => [
            ...loaded.map((row) =>
              editing.has(row.id) ? (current.find((item) => item.id === row.id) ?? row) : row
            ),
            ...current.filter(
              (row) => editing.has(row.id) && !loaded.some((next) => next.id === row.id)
            )
          ])
          setAvailable(true)
        }
      })
    }
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') {
        load()
      }
    }
    load()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [html, attempt, changedAt])

  const chooseAgain = useCallback(() => setComposition(null), [])
  const cancelDraft = useCallback(() => {
    setComposition(null)
    moveComment(null)
  }, [])
  const startDraft = useCallback(
    (target: ShareCommentDraft) => {
      if (!draft && (!moving || target.anchorContext?.markdown)) {
        setComposition({ target, editor: createCommentEditor(moving?.body) })
      } else if (moving && !draft) {
        toast.error(
          t(
            'auto.components.selfHostedArtifacts.shareViewer.markdownMoveHint',
            'Select text or choose a paragraph to move this comment.'
          )
        )
      }
    },
    [draft, moving, t]
  )

  const submit = useCallback<ShareCommentsState['submit']>(
    async (body, target = draft ?? undefined, operation) => {
      if (!target || !operation) {
        return 'failed'
      }
      const result = await write(() =>
        postShareComment(
          {
            body,
            startLine: target.range.startLine,
            endLine: target.range.endLine,
            ...(target.quote ? { quote: target.quote } : {}),
            ...(target.anchorContext ? { anchorContext: target.anchorContext } : {})
          },
          html,
          operation,
          sourceVersion
        )
      )
      if ('failure' in result) {
        return result.failure
      }
      setComments((current) =>
        current.some((item) => item.id === result.comment.id)
          ? current
          : [...current, result.comment]
      )
      setComposition(null)
      return result.comment
    },
    [draft, html, write, sourceVersion]
  )

  const editComment = useCallback(
    async (id: string, body: string, version: string, position?: ShareCommentDraft) => {
      const updated = await write(() =>
        editShareComment(html, id, body, version, position, sourceVersion)
      )
      if (updated === 'document-changed') {
        toast.error(
          html
            ? t(
                'auto.components.selfHostedArtifacts.shareViewer.documentChanged',
                'The document changed. Refresh the page and select the text again.'
              )
            : t(
                'markdownReader.page.justChanged',
                'The document has just changed. Try again in a moment.'
              )
        )
        return false
      }
      if (updated === 'conflict') {
        toast.error(
          t(
            'auto.components.selfHostedArtifacts.shareViewer.commentConflict',
            'This comment changed or was deleted. Copy your edit and refresh the page.'
          )
        )
        return false
      }
      if (updated) {
        setComments((current) => current.map((comment) => (comment.id === id ? updated : comment)))
      } else {
        toast.error(
          t(
            'auto.components.selfHostedArtifacts.shareViewer.commentEditFailed',
            "Couldn't save the change. Check that the link still opens, then try again."
          )
        )
      }
      return updated !== null
    },
    [html, write, t, sourceVersion]
  )

  const deleteComment = useCallback(
    async (id: string, version: string) => {
      const result = await write(() => deleteShareComment(html, id, version))
      if (result === 'conflict') {
        toast.error(
          t(
            'auto.components.selfHostedArtifacts.shareViewer.deleteConflict',
            'This comment changed. Refresh the page before deleting it.'
          )
        )
        return false
      }
      if (result === 'failed') {
        toast.error(
          t(
            'auto.components.selfHostedArtifacts.shareViewer.commentDeleteFailed',
            "Couldn't delete the comment. Check that the link still opens, then try again."
          )
        )
        return false
      }
      setComments((current) => current.filter((comment) => comment.id !== id))
      return true
    },
    [html, write, t]
  )

  const changeThread = useCallback(
    async (ids: readonly string[], change: ArtifactShareThreadChange) => {
      const changed = await write(() => changeShareThread(ids, change))
      if (!changed?.length) {
        toast.error(
          changed
            ? t('markdownReader.page.commentGone', 'Someone deleted this comment.')
            : t(
                'auto.components.selfHostedArtifacts.shareViewer.commentEditFailed',
                "Couldn't save the change. Check that the link still opens, then try again."
              )
        )
        return false
      }
      const byId = new Map(changed.map((comment) => [comment.id, comment]))
      setComments((current) => current.map((comment) => byId.get(comment.id) ?? comment))
      return true
    },
    [write, t]
  )
  // Someone else deleted the one that is being moved.
  const isMovedGone = moving !== null && !comments.some(({ id }) => id === moving.id)
  useEffect(() => {
    if (isMovedGone) {
      cancelDraft()
      toast.error(t('markdownReader.page.commentGone', 'Someone deleted this comment.'))
    }
  }, [isMovedGone, cancelDraft, t])
  const reload = useCallback(() => setAttempt((count) => count + 1), [])

  const value = useMemo<ShareCommentsState>(
    () => ({
      available,
      hasFailed,
      reload,
      changeThread,
      comments,
      draft,
      editor: composition?.editor,
      startDraft,
      moving,
      moveComment,
      chooseAgain,
      cancelDraft,
      submit,
      editComment,
      deleteComment
    }),
    [
      available,
      hasFailed,
      reload,
      changeThread,
      comments,
      draft,
      composition,
      moving,
      startDraft,
      cancelDraft,
      chooseAgain,
      submit,
      editComment,
      deleteComment
    ]
  )
  return <ShareCommentsContext.Provider value={value}>{children}</ShareCommentsContext.Provider>
}

export function useShareComments(): ShareCommentsState {
  const state = useContext(ShareCommentsContext)
  if (!state) {
    throw new Error('useShareComments must be used inside ShareCommentsProvider')
  }
  return state
}
