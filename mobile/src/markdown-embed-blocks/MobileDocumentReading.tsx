import type { Ref } from 'react'
import { View, type HostInstance } from 'react-native'
import { MarkdownLinkHandlerContext } from '../components/markdown/links/markdown-link-handler'
import { Presence } from '../components/motion/AutoHeight'
import { MobileFileMarkdownPreview } from '../files/markdown/MobileFileMarkdownPreview'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'
import {
  MobileMarkdownNoteBar,
  type MobileMarkdownNoteBarProps
} from '../files/session-documents/MobileMarkdownNoteBar'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useWorkspaceClient } from '../worktree/execution-hosts/use-workspace-client'
import { MobileEmbedRefreshContext } from './mobile-embed-files'

/** A document of a session as the preview of its file shows it, with what can be done at its foot. */
export function MobileDocumentReading({
  frameRef,
  session: { client, hostId, worktreeId },
  path,
  content,
  refreshes,
  bar,
  onOpenLink,
  onOpenFile
}: {
  frameRef: Ref<HostInstance> | undefined
  session: { client: MobileFilePreviewRpcSender | null; hostId: string; worktreeId: string }
  path: string
  content: string
  refreshes: number
  bar: MobileMarkdownNoteBarProps | null
  onOpenLink: (url: string) => void
  onOpenFile: (path: string) => void
}) {
  const styles = useThemedStyles(stylesSheet)
  const connected = useWorkspaceClient(hostId).state === 'connected'
  return (
    <View ref={frameRef} style={styles.frame}>
      <MarkdownLinkHandlerContext value={onOpenLink}>
        <MobileEmbedRefreshContext value={refreshes}>
          <MobileFileMarkdownPreview
            mode="preview"
            relativePath={path}
            content={content}
            // The foot of the document says so.
            truncated={false}
            byteLength={0}
            client={client}
            connected={connected}
            worktreeId={worktreeId}
            onOpenFile={onOpenFile}
            canvas={styles.canvas}
          />
        </MobileEmbedRefreshContext>
      </MarkdownLinkHandlerContext>
      <Presence>{bar ? <MobileMarkdownNoteBar {...bar} /> : null}</Presence>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  frame: { flex: 1, minHeight: 0 },
  canvas: { backgroundColor: colors.chatCanvas }
}))
