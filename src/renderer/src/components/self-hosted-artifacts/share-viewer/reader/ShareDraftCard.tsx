import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { TextCursorInput } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import {
  ARTIFACT_SHARE_COMMENT_LIMITS,
  type ArtifactShareComment
} from '../../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { newOperationId } from '../../html-comments/html-comment-surface'
import {
  SHARE_DRAFT_PLACEMENT_ID,
  shareCommentRects,
  useShareCommentPlacements
} from '../ShareCommentPlacements'
import { useShareComments, type ShareCommentDraft } from '../share-viewer-comments-state'
import { draftWhereItIsNow } from './draft-where-it-is-now'
import { ShareCommentForm } from './ShareCommentForm'
import { BELOW_BAR } from './share-reading-layout'

/** Wider than this, a line is too long to write in. */
const WIDEST = 720
/** How long to wait for a document that has just changed, which the page asks for every four seconds. */
const NEW_TEXT_WITHIN_MS = 10_000
const LOOK_AGAIN_MS = 200

function MovePreview({
  moving,
  draft,
  onMoved
}: {
  moving: ArtifactShareComment
  draft: ShareCommentDraft
  onMoved: (comment: ArtifactShareComment) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { editComment, cancelDraft, chooseAgain: again } = useShareComments()
  const [isSaving, setIsSaving] = useState(false)
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        setIsSaving(true)
        const version = moving.updatedAt ?? moving.createdAt
        if (await editComment(moving.id, moving.body, version, draft)) {
          cancelDraft()
          toast.success(t('markdownReader.page.moved', 'The comment is on its new text'))
          onMoved(moving)
        } else {
          setIsSaving(false)
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          again()
        }
      }}
    >
      <dl className="share-move">
        <dt>{t('markdownReader.page.moveFrom', 'From')}</dt>
        <dd className="is-from">{moving.quote ?? ''}</dd>
        <dt>{t('markdownReader.page.moveTo', 'To')}</dt>
        <dd>{draft.quote ?? ''}</dd>
      </dl>
      <footer>
        <button type="button" className="share-button" disabled={isSaving} onClick={again}>
          {t('markdownReader.page.chooseAgain', 'Choose again')}
        </button>
        <button type="submit" autoFocus className="share-button is-solid" disabled={isSaving}>
          {t('markdownReader.page.confirmMove', 'Move it here')}
        </button>
      </footer>
    </form>
  )
}

/** Below what a new comment is about: the box it is written in, or where a comment goes to. */
export function ShareDraftCard({
  bodyRef,
  relativePath,
  onSaved
}: {
  bodyRef: RefObject<HTMLDivElement | null>
  relativePath: string
  onSaved: (comment: ArtifactShareComment) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const { draft, moving, submit, cancelDraft } = useShareComments()
  const placement = useShareCommentPlacements().get(SHARE_DRAFT_PLACEMENT_ID)
  const [placed, setPlaced] = useState<{
    draft: ShareCommentDraft
    style: { top: number; left: number; width: number }
  } | null>(null)
  const place = placed && placed.draft === draft ? placed.style : null
  const card = useRef<HTMLDivElement>(null)
  const sent = useRef<{ id: string; body: string } | null>(null)
  const latestSubmit = useRef(submit)
  useEffect(() => {
    latestSubmit.current = submit
  }, [submit])
  useLayoutEffect(() => {
    const body = bodyRef.current
    const last = draft ? shareCommentRects(placement).at(-1) : undefined
    // Folded away for now, it stays where it was.
    if (!body || !last || !draft) {
      return
    }
    const from = body.getBoundingClientRect()
    const width = Math.min(from.width, WIDEST)
    const end = draft.wholeBlock ? width / 2 : last.right - from.left
    setPlaced({
      draft,
      style: {
        top: Math.max(last.bottom - from.top + 12, BELOW_BAR),
        left: Math.max(0, Math.min(end - width / 2, from.width - width)),
        width
      }
    })
  }, [bodyRef, draft, placement])
  const isPlaced = place !== null
  useLayoutEffect(() => {
    if (isPlaced) {
      card.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [isPlaced])
  if (!draft || !place) {
    return null
  }
  return (
    <div
      ref={card}
      className="share-draft"
      style={place}
      data-orca-export-hide="true"
      data-share-comment-chrome=""
    >
      {moving ? (
        <MovePreview moving={moving} draft={draft} onMoved={onSaved} />
      ) : (
        <>
          {draft.quote ? (
            <p className="share-draft-quote">
              <span>{draft.quote}</span>
            </p>
          ) : null}
          <ShareCommentForm
            draftKey={`new:${relativePath}`}
            submitLabel={t('markdownReader.page.post', 'Post')}
            placeholder={t('markdownReader.page.commentPlaceholder', 'Write a comment…')}
            maxLength={ARTIFACT_SHARE_COMMENT_LIMITS.body}
            room="tall"
            onSubmit={async (body) => {
              if (!placement || placement.kind === 'unresolved') {
                return 'target-changed'
              }
              // The same words again after a lost answer are the same comment.
              sent.current =
                sent.current?.body === body ? sent.current : { id: newOperationId(), body }
              let result = await submit(body, draft, sent.current.id)
              if (result === 'document-changed') {
                // Sending goes by the document that the page shows: with a new one, it is another.
                const until = performance.now() + NEW_TEXT_WITHIN_MS
                do {
                  await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS))
                } while (latestSubmit.current === submit && performance.now() < until)
                const now = bodyRef.current && draftWhereItIsNow(bodyRef.current, draft)
                if (!now) {
                  return 'target-changed'
                }
                result = await latestSubmit.current(body, now, sent.current.id)
              }
              if (typeof result === 'string') {
                return result
              }
              sent.current = null
              onSaved(result)
              return null
            }}
            onCancel={cancelDraft}
          />
        </>
      )}
    </div>
  )
}

/** While a comment waits for its new text. */
export function ShareMoveHint(): React.JSX.Element | null {
  const t = useTranslate()
  const { moving, draft, cancelDraft } = useShareComments()
  return moving && !draft ? (
    <div className="share-hint" role="status">
      <TextCursorInput aria-hidden />
      <span>{t('markdownReader.page.moveHint', 'Select its new text in the document')}</span>
      <button type="button" className="share-button" onClick={cancelDraft}>
        {t('auto.components.selfHostedArtifacts.shareViewer.commentCancel', 'Cancel')}
      </button>
    </div>
  ) : null
}
