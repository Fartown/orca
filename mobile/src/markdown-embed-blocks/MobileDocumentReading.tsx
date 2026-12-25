import type { CSSProperties, Ref } from 'react'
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
import { MobileKeptView } from './MobileKeptView'

/** A document of a session as the preview of its file shows it, with what can be done at its foot. */
export function MobileDocumentReading({
  shown,
  frameRef,
  session: { client, hostId, worktreeId },
  path,
  content,
  refreshes,
  bar,
  onOpenLink,
  onOpenFile
}: {
  /** It stays out of sight while the document is edited. */
  shown: boolean
  frameRef: Ref<HTMLDivElement>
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
    // What a page sent off still gets its answer.
    <MobileKeptView shown={shown} follows={connected ? client : null}>
      <div ref={frameRef} style={FRAME_STYLE}>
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
      </div>
    </MobileKeptView>
  )
}

const FRAME_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: '1 1 0',
  minHeight: 0
}

const stylesSheet = themedStyleSheet((colors) => ({
  canvas: { backgroundColor: colors.chatCanvas }
}))
