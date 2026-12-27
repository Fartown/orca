import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from 'react'
import { MessageSquare, MessageSquarePlus, Plus, Scan, X } from 'lucide-react'
import { useComposedRefs } from 'radix-ui/internal'
import { useElementSize } from '@/hooks/use-element-size'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type {
  HtmlMark,
  HtmlReviewEvent,
  HtmlSelection
} from '../../../../../shared/self-hosted-artifacts/html-comment-document'
import { ReviewCommentComposer } from '../share-viewer/ReviewCommentComposer'
import {
  HtmlCommentCard,
  useRetainedHtmlEdits,
  useHtmlExcerpt,
  type HtmlCommentActions,
  type HtmlCommentItem
} from './HtmlCommentCard'
import { openHtmlReview, positionHtmlSelection, type HtmlSurface } from './html-comment-surface'
import { useHtmlCommentDraft, type CreateHtmlComment } from './use-html-comment-draft'
import { useHtmlCardLayout, type HtmlMeasurements } from './use-html-card-layout'

export type { HtmlCommentItem }
type HtmlCommentProps = HtmlCommentActions & {
  webviewRef: RefObject<HtmlSurface | null>
  file: string
  shared?: boolean
  comments: HtmlCommentItem[]
  loadSource?: () => Promise<string>
  onSubmit: CreateHtmlComment
  actions?: ReactNode
}

export function HtmlCommentPanel({
  webviewRef,
  file,
  shared = false,
  comments,
  loadSource,
  onSubmit,
  onEdit,
  onDelete,
  actions
}: HtmlCommentProps): React.JSX.Element {
  const t = useTranslate()
  const root = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const session = useRef<ReturnType<typeof openHtmlReview> | null>(null)
  const awaiting = useRef<string | null>(null)
  const { ref: measure, size } = useElementSize<HTMLDivElement>()
  const panelRef = useComposedRefs(root, measure)
  const narrow = (size?.width ?? 0) < 760
  const [selection, setSelection] = useState<ReturnType<typeof positionHtmlSelection>>(null)
  const [active, setActive] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [measurements, setMeasurements] = useState<HtmlMeasurements>(() => ({
    placements: new Map()
  }))
  const [expanded, setExpanded] = useState<boolean | null>(null)
  const [picking, setPicking] = useState(false)
  const [reselect, setReselect] = useState(false)
  const moving = useRef<HtmlCommentItem | null>(null)
  const composer = useHtmlCommentDraft(webviewRef, session, file, loadSource, onSubmit, onEdit)
  const { editing, removed, trackEdit } = useRetainedHtmlEdits(comments)
  const count = comments.length + removed.size
  const draft = composer.draft?.selection
  const excerpt = useHtmlExcerpt(draft ?? {})
  const open =
    !reselect && !(narrow && picking) && (!!draft || (count > 0 && (expanded ?? !narrow)))
  const label = t('auto.components.selfHostedArtifacts.shareViewer.comments', 'Comments')
  const choose = t('auto.components.selfHostedArtifacts.shareViewer.pickElement', 'Select element')
  const add = t('auto.components.selfHostedArtifacts.shareViewer.addComment', 'Add comment')
  const cancel = t('auto.components.selfHostedArtifacts.shareViewer.commentCancel', 'Cancel')
  const replace = t('auto.components.selfHostedArtifacts.shareViewer.reselect', 'Change position')
  const audience = shared
    ? t(
        'auto.components.selfHostedArtifacts.shareViewer.publicComment',
        'Visible to anyone with this link'
      )
    : t(
        'auto.components.selfHostedArtifacts.shareViewer.privateComment',
        'Workspace note · not public'
      )

  const showCard = useCallback((id: string) => {
    awaiting.current = null
    setExpanded(true)
    setActive(id)
  }, [])
  const reveal = useCallback((id: string) => {
    awaiting.current = id
    setActive(id)
    setFailed(null)
    session.current?.send({ type: 'active', id, reveal: true })
  }, [])
  const begin = (target: HtmlSelection): void => {
    if (composer.saving || (draft && !reselect)) {
      return
    }
    awaiting.current = null
    composer.begin(target, moving.current ?? undefined)
    moving.current = null
    setSelection(null)
    setPicking(false)
    setReselect(false)
    session.current?.send({ type: 'clear' })
  }
  const handleEvent = useEffectEvent(
    (event: Exclude<HtmlReviewEvent, { type: 'verified' }>, webview: HtmlSurface) => {
      switch (event.type) {
        case 'target': {
          if (event.selection?.anchorContext?.html?.element) {
            begin(event.selection)
          } else {
            setSelection(positionHtmlSelection(event.selection, webview, root.current))
          }
          break
        }
        case 'picking':
          setPicking(event.enabled)
          break
        case 'missing':
          setMeasurements({
            placements: new Map(event.placements.map((p) => [p.id, p])),
            viewportHeight: event.viewportHeight
          })
          break
        case 'reveal':
          if (!draft) {
            showCard(event.id)
          }
          break
        case 'revealed':
          if (awaiting.current === event.id) {
            awaiting.current = null
            if (!event.visible) {
              setFailed(event.id)
            } else if (narrow && !draft) {
              setExpanded(false)
            }
          }
          break
      }
    }
  )
  useEffect(() => {
    const webview = webviewRef.current
    if (!webview) {
      return
    }
    const review = openHtmlReview(webview, (event) => handleEvent(event, webview))
    session.current = review
    return () => {
      review.dispose()
      session.current = null
    }
  }, [webviewRef])

  useEffect(() => {
    const marks: HtmlMark[] = comments.flatMap(({ id, quote, anchorContext }) =>
      quote ? [{ id, quote, anchorContext }] : []
    )
    if (draft) {
      marks.push({ ...draft, id: 'draft' })
    }
    session.current?.send({ type: 'marks', marks })
  }, [comments, draft, webviewRef])
  useEffect(() => {
    session.current?.send({ type: 'active', id: draft ? 'draft' : active })
  }, [active, draft, webviewRef])

  const togglePick = (enabled: boolean): void => {
    setSelection(null)
    session.current?.send({ type: 'pick', enabled })
  }
  const cancelPick = (): void => {
    moving.current = null
    togglePick(false)
    setReselect(false)
    session.current?.send({ type: 'clear' })
  }
  useEffect(() => {
    if (!picking && !reselect) {
      return
    }
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing) {
        moving.current = null
        setReselect(false)
        session.current?.send({ type: 'pick', enabled: false })
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [picking, reselect])

  const order = useMemo(() => {
    const rows = [...comments, ...removed.values()].map((comment) => ({
      id: comment.id,
      comment,
      date: comment.createdAt
    }))
    const candidates = draft ? [{ id: 'draft', comment: null, date: '' }, ...rows] : rows
    const top = (id: string): number => measurements.placements.get(id)?.top ?? Infinity
    return candidates.sort(
      (a, b) => top(a.id) - top(b.id) || a.date.localeCompare(b.date) || a.id.localeCompare(b.id)
    )
  }, [comments, removed, draft, measurements])
  useHtmlCardLayout(
    rail,
    webviewRef,
    measurements,
    draft ? 'draft' : active,
    narrow,
    open,
    order.map((row) => row.id).join(',')
  )
  const pickButton = (
    <Button
      variant={open ? 'ghost' : 'outline'}
      size={open ? 'icon-xs' : 'sm'}
      aria-label={choose}
      aria-pressed={picking}
      title={choose}
      onClick={() => togglePick(!picking)}
    >
      <Scan />
      {!open && choose}
    </Button>
  )
  return (
    <>
      <div ref={panelRef} className="pointer-events-none absolute inset-0 z-20">
        {(!draft || reselect) && !picking && selection ? (
          <Button
            type="button"
            aria-label={reselect ? replace : add}
            className="pointer-events-auto absolute"
            style={{ left: selection.left, top: selection.top }}
            size={selection.wholeBlock ? 'icon-xs' : 'sm'}
            variant={selection.wholeBlock ? 'outline' : 'default'}
            onPointerDown={(event) => {
              event.preventDefault()
              begin(selection.target)
            }}
            onClick={() => begin(selection.target)}
          >
            {selection.wholeBlock ? (
              <Plus className="size-3" />
            ) : (
              <>
                <MessageSquarePlus />
                {reselect
                  ? replace
                  : t(
                      'auto.components.selfHostedArtifacts.shareViewer.commentSelection',
                      'Comment'
                    )}
              </>
            )}
          </Button>
        ) : null}
        {picking ? (
          <div
            role="status"
            className="pointer-events-auto absolute inset-x-2 bottom-3 mx-auto flex w-fit max-w-full items-center gap-2 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-floating"
          >
            {t(
              'auto.components.selfHostedArtifacts.shareViewer.pickHint',
              'Select an element or drag on an image. ↑ selects the parent, Enter confirms, Esc cancels.'
            )}
            <Button variant="ghost" size="sm" onClick={cancelPick}>
              {cancel}
            </Button>
          </div>
        ) : !open && (!selection || selection.wholeBlock || reselect) ? (
          <div
            className={`pointer-events-auto absolute right-3 flex items-center gap-1 ${shared ? 'bottom-3' : 'bottom-24'}`}
          >
            {pickButton}
            {reselect ? (
              <Button variant="outline" size="sm" onClick={cancelPick}>
                {cancel}
              </Button>
            ) : count ? (
              <Button variant="outline" size="sm" onClick={() => setExpanded(true)}>
                <MessageSquare />
                {label} {count}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {open || editing.size ? (
        <aside
          style={open ? undefined : { display: 'none' }}
          aria-label={label}
          data-html-comments=""
          className={`order-last flex min-h-0 shrink-0 flex-col border-border bg-editor-surface text-foreground ${narrow ? 'absolute inset-x-0 bottom-0 z-30 max-h-[48%] border-t shadow-floating' : 'relative w-72 border-l'}`}
        >
          <div className="flex min-h-10 shrink-0 items-center gap-1 border-b px-3 py-1.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-medium">
                <MessageSquare className="size-3.5" />
                {label} {count || null}
              </div>
              <div className="text-2xs text-muted-foreground">{audience}</div>
            </div>
            {draft ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={composer.saving}
                onClick={() => {
                  setReselect(true)
                  setSelection(null)
                }}
              >
                {replace}
              </Button>
            ) : (
              pickButton
            )}
            {!draft && comments.length > 0 ? actions : null}
            {!draft ? (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={t('common.close', 'Close')}
                onClick={() => setExpanded(false)}
              >
                <X />
              </Button>
            ) : null}
          </div>
          <div
            ref={rail}
            className={`scrollbar-editor flex min-h-0 grow flex-col gap-2 overflow-y-auto p-3 [overflow-anchor:none] [&_.orca-diff-comment-actions-pill]:shrink-0 ${shared ? '' : 'mb-24'}`}
          >
            {order.map(({ id, comment }) => {
              if (!comment) {
                return (
                  <div key={composer.draft?.key} data-html-position="draft" className="shrink-0">
                    <ReviewCommentComposer
                      draft={{ quote: excerpt }}
                      moving={composer.draft?.moving ? (shared ? 'public' : 'private') : undefined}
                      initialBody={composer.draft?.body}
                      onBodyChange={composer.setBody}
                      onSubmitting={composer.setSaving}
                      cancelDraft={composer.cancel}
                      submit={async (body) => {
                        const result = await composer.submit(body)
                        if (typeof result !== 'string') {
                          showCard(result.id)
                        }
                        return result
                      }}
                    />
                  </div>
                )
              }
              const deleted = removed.has(id)
              const placement = deleted ? undefined : measurements.placements.get(id)
              return (
                <HtmlCommentCard
                  key={id}
                  comment={comment}
                  state={placement?.state}
                  active={active === id}
                  failed={failed === id}
                  shared={shared}
                  editDeleted={deleted}
                  trackEdit={trackEdit}
                  jump={placement?.top !== undefined && !draft}
                  reveal={reveal}
                  changePosition={
                    draft || editing.has(id)
                      ? undefined
                      : (item) => {
                          moving.current = item
                          setSelection(null)
                          setReselect(true)
                        }
                  }
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              )
            })}
          </div>
        </aside>
      ) : null}
    </>
  )
}
