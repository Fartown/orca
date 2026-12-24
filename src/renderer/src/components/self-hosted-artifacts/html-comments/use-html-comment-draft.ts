import { type RefObject, useCallback, useLayoutEffect, useState } from 'react'
import type { HtmlSelection } from '../../../../../shared/self-hosted-artifacts/html-comment-document'
import type { ShareCommentDraft } from '../share-viewer/share-viewer-comments-state'
import type { ShareCommentPostError } from '../share-viewer/share-viewer-comments-client'
import { newOperationId, type HtmlSurface, type openHtmlReview } from './html-comment-surface'

import type { HtmlCommentActions, HtmlCommentItem } from './HtmlCommentCard'

type Draft = {
  moving?: HtmlCommentItem
  selection: HtmlSelection
  body: string
  key: string
  retry?: { id: string; target: ShareCommentDraft }
}

export type CreateHtmlComment = (
  body: string,
  target: ShareCommentDraft,
  operation: string
) => Promise<{ id: string } | ShareCommentPostError | 'local'>

// A guest reload replaces the panel. Never persist drafts to disk or restore across tabs/files.
const saved = new WeakMap<HtmlSurface, Map<string, Draft>>()

async function sourceRange(load: () => Promise<string>, selection: HtmlSelection) {
  try {
    const source = await load()
    if (source && source.length <= 8 * 1024 * 1024) {
      const { createHtmlSourceLocator } =
        await import('../../../../../shared/self-hosted-artifacts/html-source-lines')
      return createHtmlSourceLocator(source)(selection)
    }
  } catch {
    // A rendered selection may have no readable or literal source.
  }
  return null
}

export function useHtmlCommentDraft(
  webviewRef: RefObject<HtmlSurface | null>,
  session: RefObject<ReturnType<typeof openHtmlReview> | null>,
  file: string,
  loadSource: (() => Promise<string>) | undefined,
  onSubmit: CreateHtmlComment,
  onEdit: HtmlCommentActions['onEdit']
) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)

  useLayoutEffect(() => {
    const surface = webviewRef.current
    if (surface) {
      setDraft(saved.get(surface)?.get(file) ?? null)
    }
  }, [file, webviewRef])

  const update = useCallback(
    (next: Draft | null) => {
      const surface = webviewRef.current
      if (surface) {
        const files = saved.get(surface) ?? new Map<string, Draft>()
        if (next) {
          files.set(file, next)
        } else {
          files.delete(file)
        }
        saved.set(surface, files)
      }
      setDraft(next)
    },
    [file, webviewRef]
  )

  const submit = async (body: string) => {
    const guest = session.current
    if (!guest || !draft) {
      return 'target-changed' as const
    }
    const { selection, retry } = draft
    const range =
      !retry && loadSource && !selection.anchorContext?.html?.element
        ? await sourceRange(loadSource, selection)
        : null
    if (
      guest !== session.current ||
      !(await guest.verify(selection)) ||
      guest !== session.current
    ) {
      return 'target-changed' as const
    }
    const operation = retry ?? {
      id: newOperationId(),
      target: {
        quote: selection.quote,
        anchorContext: selection.anchorContext,
        range: range ?? { startLine: 0, endLine: 0 }
      }
    }
    if (draft.moving) {
      const { id, updatedAt, createdAt } = draft.moving
      const ok = await onEdit(id, body, updatedAt ?? createdAt, operation.target).catch(() => false)
      if (!ok) {
        return 'conflict' as const
      }
      update(null)
      return { id }
    }
    update({ ...draft, retry: operation })
    const result = await onSubmit(body, operation.target, operation.id).catch(
      () => 'local' as const
    )
    if (typeof result !== 'string') {
      update(null)
    }
    return result
  }

  return {
    draft,
    saving,
    setSaving,
    submit,
    begin: (selection: HtmlSelection, original?: HtmlCommentItem) => {
      const moving = original ?? draft?.moving
      update({
        selection,
        moving,
        body: moving?.body ?? draft?.body ?? '',
        key: newOperationId()
      })
    },
    setBody: (body: string) => {
      if (draft) {
        update({ ...draft, body, retry: undefined })
      }
    },
    cancel: () => update(null)
  }
}
