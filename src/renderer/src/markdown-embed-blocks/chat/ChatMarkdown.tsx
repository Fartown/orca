import { useContext, useMemo, type ComponentProps } from 'react'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import CommentMermaidBlock from '@/components/comment-markdown/CommentMermaidBlock'
import {
  nativeChatImageFileLinkContext,
  NativeChatMarkdownImageOwnerContext
} from '@/components/native-chat/media/images/native-chat-markdown-image-owner'
import { findNativeChatTabOwnerWorktreeId } from '@/components/native-chat/pane/ownership/native-chat-tab-owner'
import type { ReaderGesture } from '@/components/native-chat/viewport/scroll/native-chat-autoscroll'
import { NativeChatMarkdownCodeBlockContext } from '@/components/native-chat/markdown/native-chat-markdown-code-block-context'
import { NativeChatForwardedGestureContext } from '@/components/native-chat/viewport/scroll/native-chat-reader-scroll-input'
import { useAppStore } from '@/store/index'
import { subscribeAppStoreKeys } from '@/store/use-app-store-keys'
import type { HtmlBoxGuestMessage } from '../../../../shared/markdown-embed-blocks/html-box-messages'
import { chatEmbedFiles } from '../document-embed-files'
import { EmbedSurfaceContext, type EmbedDocument, type EmbedSurface } from '../embed-surface'
import '../layout-blocks.css'

/** A message, open for as long as the tab of its conversation is and has not gone on to another. */
const openMessage = (
  tabId: string,
  sessionId: string | null | undefined,
  rowKey: string | undefined
): EmbedDocument => ({
  key: `${tabId} ${sessionId} ${rowKey}`,
  isOpen: () => {
    const state = useAppStore.getState()
    const worktreeId = findNativeChatTabOwnerWorktreeId(state, tabId)
    const tabs = worktreeId === null ? [] : (state.unifiedTabsByWorktree[worktreeId] ?? [])
    return tabs.some(
      // The chat of a terminal goes by the terminal's name, any other by the tab's own.
      ({ id, entityId }) =>
        entityId === tabId || (id === tabId && (!sessionId || entityId === sessionId))
    )
  },
  subscribe: (listener) => subscribeAppStoreKeys(['unifiedTabsByWorktree'], listener)
})

/** What the reader did in a page, as the transcript would have seen it. */
const readerGesture = (message: HtmlBoxGuestMessage & { kind: 'gesture' }): ReaderGesture =>
  message.input === 'wheel'
    ? { kind: 'wheel', deltaY: message.deltaY, zoom: false }
    : { kind: message.input === 'press' ? 'content-press' : 'touch-drag' }

const renderMermaid = (source: string): React.JSX.Element => (
  <CommentMermaidBlock content={source.trim()} />
)

/** The Markdown of a chat: its blocks read files of the chat's workspace, and pages keep running. */
export function ChatMarkdown(props: ComponentProps<typeof CommentMarkdown>): React.JSX.Element {
  const owner = useContext(NativeChatMarkdownImageOwnerContext)
  const forwardGesture = useContext(NativeChatForwardedGestureContext)
  const { fileLinkContext = null, runtimeContext, sessionId } = owner ?? {}
  const tabId = fileLinkContext?.sourceTabId
  const { rowKey } = useContext(NativeChatMarkdownCodeBlockContext)
  const document = useMemo(
    () => (tabId === undefined ? null : openMessage(tabId, sessionId, rowKey)),
    [rowKey, sessionId, tabId]
  )
  // Not from `owner` itself: it is a new one each time the chat is shown or hidden.
  const files = useMemo(
    () =>
      runtimeContext === undefined
        ? null
        : chatEmbedFiles(
            nativeChatImageFileLinkContext({ fileLinkContext, runtimeContext, isVisible: true }),
            runtimeContext
          ),
    [fileLinkContext, runtimeContext]
  )
  const surface = useMemo<EmbedSurface>(
    () => ({
      document,
      files,
      renderMermaid,
      onGesture: forwardGesture ? (message) => forwardGesture(readerGesture(message)) : undefined
    }),
    [document, files, forwardGesture]
  )
  return (
    <EmbedSurfaceContext value={surface}>
      <CommentMarkdown {...props} />
    </EmbedSurfaceContext>
  )
}
