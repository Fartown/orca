import { Copy, MessageSquarePlus } from 'lucide-react'
import type { RefObject } from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { SelectionAction } from '../../native-chat/selection-quotes/SelectionAddToChatPopover'
import { readMarkdownPreviewSelection } from '../../markdown-review-anchor-recovery/preview-document'
import { useIsInReader } from '../reader-session'
import { openNoteOn } from './ReaderPreviewLayer'

type SelectionActions = {
  side: 'top' | 'bottom'
  before: readonly SelectionAction[]
  after: readonly SelectionAction[]
}

const NONE: SelectionActions = { side: 'top', before: [], after: [] }

const elementOf = (node: Node | null | undefined): Element | null =>
  node instanceof Element ? node : (node?.parentElement ?? null)

export function commentAction(t: Translate, onSelect: () => void): SelectionAction {
  return {
    label: t('markdownReader.notes.write', 'Comment'),
    icon: <MessageSquarePlus />,
    onSelect
  }
}

export function copyAction(t: Translate): SelectionAction {
  return {
    label: t('markdownReader.notes.copy', 'Copy'),
    icon: <Copy />,
    onSelect: () => {
      const text = window.getSelection()?.toString()
      if (text) {
        void window.api.ui.writeClipboardText(text)
      }
    }
  }
}

/** What a reader offers for selected text besides adding it to a chat. */
export function usePreviewSelectionActions(
  root: RefObject<HTMLElement | null>,
  canComment: boolean
): SelectionActions {
  const t = useTranslate()
  const isInReader = useIsInReader()
  if (!isInReader) {
    return NONE
  }
  const comment = (): void => {
    const last = readMarkdownPreviewSelection(root.current)?.lastKey
    const lastBlock =
      last && root.current?.querySelector(`[data-annotation-block-key="${CSS.escape(last)}"]`)
    if (lastBlock) {
      openNoteOn(lastBlock)
      return
    }
    const selection = window.getSelection()
    for (const node of [selection?.anchorNode, selection?.focusNode]) {
      const block = elementOf(node)?.closest('[data-annotation-block-key]')
      if (block && root.current?.contains(block)) {
        openNoteOn(block)
        return
      }
    }
  }
  return {
    side: 'bottom',
    before: canComment ? [commentAction(t, comment)] : [],
    after: [copyAction(t)]
  }
}
