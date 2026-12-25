import { useState, type CSSProperties, type Ref } from 'react'
import type { ExecutionHostId } from '../../../src/shared/execution-host/execution-host'
import { MarkdownLinkHandlerContext } from '../components/markdown/links/markdown-link-handler'
import { Presence } from '../components/motion/AutoHeight'
import { MobileFileMarkdownPreview } from '../files/markdown/MobileFileMarkdownPreview'
import { useMobileSessionMarkdownFileLinkOpener } from '../files/markdown/use-mobile-markdown-file-link-opener'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'
import {
  MobileMarkdownNoteBar,
  type MobileMarkdownNoteBarProps
} from '../files/session-documents/MobileMarkdownNoteBar'
import { useRouteShown } from '../navigation/route-shown'
import { useWorkspaceRouteHandoff } from '../navigation/workspace-route-handoff'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useWorkspaceClient } from '../worktree/execution-hosts/use-workspace-client'
import { MobileEmbedRefreshContext, MobileLostDocumentContext } from './mobile-embed-document'
import { MobileKeptView } from './MobileKeptView'
import { useDocumentPath } from './use-document-path'

/** A document of a session as the preview of its file shows it, with what can be done at its foot. */
export function MobileDocumentReading({
  shown,
  frameRef,
  session,
  tab,
  content,
  refreshes,
  bar,
  onOpenLink,
  onOpenFileFailed
}: {
  /** It stays out of sight while the document is edited. */
  shown: boolean
  frameRef: Ref<HTMLDivElement>
  session: {
    client: MobileFilePreviewRpcSender | null
    hostId: string
    executionHost?: ExecutionHostId
    worktreeId: string
  }
  tab: { relativePath: string; filePath?: string }
  content: string
  refreshes: number
  bar: MobileMarkdownNoteBarProps | null
  onOpenLink: (url: string) => void
  onOpenFileFailed: (message: string) => void
}) {
  const styles = useThemedStyles(stylesSheet)
  const { client, hostId, worktreeId } = session
  const connected = useWorkspaceClient(hostId).state === 'connected'
  const isSeen = useRouteShown() && shown
  // What is changed in the editor is not for the pages here before the reader is back.
  const [seen, setSeen] = useState(content)
  if (isSeen && seen !== content) {
    setSeen(content)
  }
  const { path, lost } = useDocumentPath(tab, worktreeId, connected ? client : null, refreshes)
  const openFile = useMobileSessionMarkdownFileLinkOpener({
    ...session,
    documentPath: path ?? tab.relativePath,
    pushPreviewRoute: useWorkspaceRouteHandoff().push,
    onOpenFailed: onOpenFileFailed
  })
  return (
    // What a page sent off still gets its answer.
    <MobileKeptView shown={shown} follows={connected ? client : null}>
      <div ref={frameRef} style={FRAME_STYLE}>
        <MarkdownLinkHandlerContext value={onOpenLink}>
          <MobileEmbedRefreshContext value={refreshes}>
            <MobileLostDocumentContext value={lost}>
              <MobileFileMarkdownPreview
                mode="preview"
                relativePath={path ?? tab.relativePath}
                isPathKnown={path !== null}
                content={isSeen ? content : seen}
                // The foot of the document says so.
                truncated={false}
                byteLength={0}
                client={client}
                connected={connected}
                worktreeId={worktreeId}
                onOpenFile={openFile}
                canvas={styles.canvas}
              />
            </MobileLostDocumentContext>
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
