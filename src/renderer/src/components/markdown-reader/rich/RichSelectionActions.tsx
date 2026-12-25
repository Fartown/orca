import type { RefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { useTranslate } from '@/i18n/use-translate'
import { formatNativeChatQuote } from '../../../../../shared/native-chat/input/quotes/native-chat-quote-selection'
import { fencedCode } from '../../editor/contextual-copy/selection-copy'
import { getRichMarkdownCommentBlocks } from '../../editor/rich-markdown/review/rich-markdown-comment-blocks'
import { openAddToChatMenuAt } from '../../native-chat/selection-quotes/add-to-chat-point-menu'
import {
  SelectionAddToChatPopover,
  type QuotableSelection
} from '../../native-chat/selection-quotes/SelectionAddToChatPopover'
import { commentAction, copyAction } from '../preview/use-preview-selection-actions'

/** The selected text, below the lines of the file that it is on. */
function readSelection(
  editor: Editor,
  relativePath: string,
  lineOffset: number
): QuotableSelection | null {
  const selection = window.getSelection()
  const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null
  const text = selection?.toString().trim()
  if (!range || !text || !editor.view.dom.contains(range.commonAncestorContainer)) {
    return null
  }
  const { from, to } = editor.state.selection
  const blocks = getRichMarkdownCommentBlocks(editor).filter(
    (block) => block.to > from && block.from < to
  )
  const [first] = blocks
  const start = first ? first.startLine + lineOffset : 0
  const end = first ? blocks.at(-1)!.endLine + lineOffset : 0
  const lines = first ? `:${start === end ? start : `${start}-${end}`}` : ''
  return { text: `${relativePath}${lines}\n${fencedCode(text, 'md')}`, range }
}

/** Below text that is selected in the editor: comment on it, add it to a chat, copy it. */
export function RichSelectionActions({
  editor,
  scrollContainerRef,
  worktreeId,
  relativePath,
  lineOffset,
  onComment
}: {
  editor: Editor
  scrollContainerRef: RefObject<HTMLDivElement | null>
  worktreeId: string
  relativePath: string | undefined
  lineOffset: number
  onComment?: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!relativePath) {
    return null
  }
  return (
    <SelectionAddToChatPopover
      rootRef={scrollContainerRef}
      enabled
      side="bottom"
      before={onComment ? [commentAction(t, onComment)] : []}
      after={[copyAction(t)]}
      readQuotable={() => readSelection(editor, relativePath, lineOffset)}
      onAdd={(text, button) =>
        openAddToChatMenuAt({
          worktreeId,
          quote: formatNativeChatQuote(text),
          launchSource: 'native_chat',
          x: button.left,
          y: button.bottom
        })
      }
    />
  )
}
