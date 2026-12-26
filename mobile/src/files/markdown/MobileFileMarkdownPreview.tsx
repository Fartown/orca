import { useMemo, useRef } from 'react'
import { withFrontMatterAsCode } from './mobile-markdown-front-matter'
import { MobileEmbedDocumentContext } from '../../markdown-embed-blocks/mobile-embed-document'
import { MobileMarkdownPreviewImage } from './MobileMarkdownPreviewImage'
import type { MobileFilePreviewRpcSender } from '../preview/mobile-file-preview-operations'
import { classifyMobileArtifact } from '../preview/mobile-artifact-kind'
import { ScrollView, type ScrollViewInstance, type StyleProp, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MobileMarkdown } from '../../components/markdown/MobileMarkdown'
import { MOBILE_MARKDOWN_DOCUMENT_SCALE } from '../../components/markdown/mobile-markdown-styles'
import {
  MobileFilePreviewSourceText,
  MobileFilePreviewTruncatedNote
} from '../preview/MobileFilePreviewSourceText'
import type { MobilePreviewMode } from '../preview/documents/MobilePreviewSourceTabs'
import { filePreviewStylesSheet } from '../preview/mobile-file-preview-styles'
import { spacing } from '../../theme/mobile-theme'
import { useThemedStyles } from '../../theme/themed-styles'

type Props = {
  mode: MobilePreviewMode
  relativePath: string
  /** False while the host has yet to say where that is: until then nothing beside it is read. */
  isPathKnown?: boolean
  content: string
  truncated: boolean
  byteLength: number
  client?: MobileFilePreviewRpcSender | null
  connected: boolean
  worktreeId?: string
  initialLine?: number
  onOpenFile?: (pathText: string) => void
  /** Of the place the preview is in, when that is not a page of its own. */
  canvas?: StyleProp<ViewStyle>
}

export function MobileFileMarkdownPreview({
  mode,
  relativePath,
  isPathKnown = true,
  content,
  truncated,
  byteLength,
  initialLine,
  client,
  connected,
  worktreeId,
  onOpenFile,
  canvas
}: Props) {
  const styles = useThemedStyles(filePreviewStylesSheet)
  const insets = useSafeAreaInsets()
  const scrollRef = useRef<ScrollViewInstance>(null)
  const embedDocument = useMemo(
    () =>
      worktreeId
        ? {
            client: client ?? null,
            connected,
            worktreeId,
            path: isPathKnown ? relativePath : null
          }
        : null,
    [client, connected, isPathKnown, relativePath, worktreeId]
  )
  return mode === 'preview' ? (
    <ScrollView
      ref={scrollRef}
      style={[styles.scroll, canvas]}
      contentContainerStyle={[
        styles.markdownContent,
        { paddingBottom: insets.bottom + spacing.xl }
      ]}
    >
      {truncated ? <MobileFilePreviewTruncatedNote byteLength={byteLength} /> : null}
      <MobileEmbedDocumentContext value={embedDocument}>
        <MobileMarkdown
          content={withFrontMatterAsCode(content)}
          textScale={MOBILE_MARKDOWN_DOCUMENT_SCALE}
          onOpenFile={onOpenFile}
          scrollView={scrollRef}
          documentImages={worktreeId !== undefined}
          renderImage={
            worktreeId
              ? (href, alt, width, layout) => {
                  if (!/^https?:\/\//i.test(href)) {
                    const kind = classifyMobileArtifact((href.split(/[?#]/, 1)[0] ?? '').trim())
                    if (kind !== 'image' && kind !== 'vector') {
                      return null
                    }
                  }
                  return (
                    <MobileMarkdownPreviewImage
                      key={`${worktreeId}:${relativePath}:${href}`}
                      client={client ?? null}
                      connected={connected && isPathKnown}
                      worktreeId={worktreeId}
                      documentPath={relativePath}
                      href={href}
                      alt={alt}
                      width={width}
                      layout={layout}
                    />
                  )
                }
              : undefined
          }
        />
      </MobileEmbedDocumentContext>
    </ScrollView>
  ) : (
    <MobileFilePreviewSourceText
      relativePath={relativePath}
      content={content}
      truncated={truncated}
      byteLength={byteLength}
      initialLine={initialLine}
    />
  )
}
