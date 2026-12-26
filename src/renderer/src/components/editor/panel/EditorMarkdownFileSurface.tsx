import { useCallback, useEffect } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { MarkdownViewMode, OpenFile } from '@/store/slices/editor/types/open-file'
import { Button } from '@/components/ui/button'
import { RICH_MARKDOWN_MAX_SIZE_BYTES } from '../../../../../shared/editor/markdown/rich-markdown-size-limit'
import { formatBytes } from '../../../../../shared/text/format-bytes'
import { MarkdownPreview, RichMarkdownEditor } from '../editor-lazy-views'
import { extractFrontMatter } from '../../../../../shared/markdown/markdown-front-matter'
import {
  byteOrderMarkRichEditing,
  frontMatterRichEditing
} from '../markdown/source-scanning/markdown-frontmatter'
import { exceedsMarkdownRenderOverrideSizeLimit } from '../markdown/render-mode/markdown-rich-size-limit'
import type { MarkdownRenderState } from '../markdown/render-mode/markdown-render-mode'
import { RichMarkdownErrorBoundary } from '../rich-markdown/instance/RichMarkdownErrorBoundary'
import { usePendingMarkdownAnchor } from '../markdown/navigation/usePendingMarkdownAnchor'
import type { useMarkdownDocuments } from '../markdown/documents/useMarkdownDocuments'
import { KeepSeenVersion } from '../../markdown-reader/changes/seen-versions'
import { MarkdownReaderFrame } from '../../markdown-reader/MarkdownReaderFrame'
import { appStoreActions } from '@/store/actions'

type MarkdownDocumentsController = ReturnType<typeof useMarkdownDocuments>

/** A Markdown file as it is read, edited, or written; the first two have a reader around them. */
export function EditorMarkdownFileSurface(
  props: Parameters<typeof MarkdownFileView>[0]
): React.JSX.Element {
  return (
    <>
      <KeepSeenVersion file={props.activeFile} content={props.currentContent} />
      <MarkdownFileView {...props} />
    </>
  )
}

function MarkdownFileView({
  activeFile,
  viewStateScopeId,
  editorViewStateKey,
  currentContent,
  mdViewMode,
  inlineMarkdownRenderState,
  showMarkdownTableOfContents,
  onCloseMarkdownTableOfContents,
  markdownAnnotationsEnabled,
  markdownDocuments,
  getMarkdownSourceLineOffset,
  handleContentChange,
  handleDirtyStateHint,
  monacoEditor
}: {
  activeFile: OpenFile
  viewStateScopeId: string
  editorViewStateKey: string
  currentContent: string
  mdViewMode: MarkdownViewMode
  inlineMarkdownRenderState: MarkdownRenderState | null
  showMarkdownTableOfContents: boolean
  onCloseMarkdownTableOfContents: () => void
  markdownAnnotationsEnabled: boolean
  markdownDocuments: MarkdownDocumentsController
  getMarkdownSourceLineOffset: (frontMatterRaw: string) => number
  handleContentChange: (content: string) => void
  handleDirtyStateHint: (dirty: boolean) => void
  monacoEditor: React.JSX.Element
}): React.JSX.Element {
  const t = useTranslate()
  const setSizeOverride = appStoreActions.setMarkdownRichModeSizeOverride
  const pendingAnchor = usePendingMarkdownAnchor(
    activeFile.id,
    viewStateScopeId,
    activeFile.worktreeId
  )
  const consumePendingMarkdownAnchor = appStoreActions.consumePendingMarkdownAnchor
  const settlePendingAnchor = useCallback(() => {
    if (pendingAnchor) {
      consumePendingMarkdownAnchor(pendingAnchor)
    }
  }, [consumePendingMarkdownAnchor, pendingAnchor])
  const renderedMode = inlineMarkdownRenderState?.renderMode
  const revealsAnchor = renderedMode === 'rich-editor' || renderedMode === 'preview'
  useEffect(() => {
    // Why: Monaco cannot reveal a heading; drop the anchor so it cannot jump a later rich render.
    if (!revealsAnchor) {
      settlePendingAnchor()
    }
  }, [revealsAnchor, settlePendingAnchor])

  if (activeFile.conflict?.conflictStatus === 'unresolved') {
    return <div className="h-full min-h-0">{monacoEditor}</div>
  }
  if (!inlineMarkdownRenderState) {
    return <div className="h-full min-h-0">{monacoEditor}</div>
  }
  const { renderMode, richModeUnsupportedMessage, richModeUnsupportedOverrideActive } =
    inlineMarkdownRenderState
  if (renderMode === 'source' && mdViewMode === 'rich') {
    // Why: past the hard render cap no override is safe — rich mode would freeze the renderer.
    const canOverride = !exceedsMarkdownRenderOverrideSizeLimit(currentContent)
    const richFallbackMessage =
      richModeUnsupportedMessage ??
      t(
        'editor.richMarkdown.tooLarge',
        'File is larger than the {{limit}} rich editing limit. Showing source mode instead.',
        { limit: formatBytes(RICH_MARKDOWN_MAX_SIZE_BYTES) }
      )
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex items-center gap-3 border-b border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span className="min-w-0 flex-1">{richFallbackMessage}</span>
          {/* Why: both fallbacks are the user's call — size costs responsiveness, unsupported
              syntax risks a round-trip rewrite. Neither is ours to decide for them. */}
          {canOverride ? (
            <OpenRichAnywayButton onClick={() => setSizeOverride(activeFile.id, true)} />
          ) : null}
        </div>
        <div className="min-h-0 flex-1 h-full">{monacoEditor}</div>
      </div>
    )
  }
  if (renderMode === 'rich-editor') {
    const frontMatter = extractFrontMatter(currentContent)
    // Front matter keeps the BOM in its raw block; otherwise the BOM is split off the same way.
    const richEditing = frontMatter
      ? frontMatterRichEditing(frontMatter)
      : byteOrderMarkRichEditing(currentContent)
    const editorContent = richEditing ? richEditing.body : currentContent
    const onContentChange = richEditing
      ? (body: string): void => handleContentChange(richEditing.join(body))
      : handleContentChange
    const onSave = richEditing
      ? (body: string): Promise<boolean> => markdownDocuments.mdSave(richEditing.join(body))
      : markdownDocuments.mdSave

    return (
      <MarkdownReaderFrame
        file={activeFile}
        content={currentContent}
        kind="rich"
        documents={markdownDocuments.markdownDocuments}
        viewKey={editorViewStateKey}
      >
        <div className="h-full min-h-0">
          {/* Remount per pane and contain TipTap render failures to this editor. */}
          <RichMarkdownErrorBoundary key={viewStateScopeId} fileId={activeFile.id}>
            <RichMarkdownEditor
              fileId={activeFile.id}
              viewStateId={viewStateScopeId}
              content={editorContent}
              filePath={activeFile.filePath}
              worktreeId={activeFile.worktreeId}
              externalSshTargetId={activeFile.externalSshTargetId}
              runtimeEnvironmentId={activeFile.runtimeEnvironmentId}
              operationProvenance={activeFile.operationProvenance}
              scrollCacheKey={`${editorViewStateKey}:rich`}
              onContentChange={onContentChange}
              onDirtyStateHint={handleDirtyStateHint}
              onSave={onSave}
              onOpenDocLink={markdownDocuments.onOpenDocLink}
              markdownDocuments={markdownDocuments.markdownDocuments}
              showTableOfContents={showMarkdownTableOfContents}
              onCloseTableOfContents={onCloseMarkdownTableOfContents}
              markdownAnnotationsEnabled={markdownAnnotationsEnabled}
              markdownAnnotationFilePath={activeFile.relativePath}
              markdownSourceLineOffset={
                frontMatter ? getMarkdownSourceLineOffset(frontMatter.raw) : 0
              }
              markdownReviewContent={currentContent}
              pendingAnchor={pendingAnchor}
              onPendingAnchorSettled={settlePendingAnchor}
              headerSlot={richModeUnsupportedOverrideActive ? <RichModeOverrideBanner /> : null}
            />
          </RichMarkdownErrorBoundary>
        </div>
      </MarkdownReaderFrame>
    )
  }
  if (renderMode === 'preview') {
    const shouldExplainRichFallback = mdViewMode === 'rich' && richModeUnsupportedMessage
    return (
      <MarkdownReaderFrame
        file={activeFile}
        content={currentContent}
        kind="preview"
        documents={markdownDocuments.markdownDocuments}
        viewKey={editorViewStateKey}
      >
        <div className="flex h-full min-h-0 flex-col">
          {shouldExplainRichFallback ? (
            <div className="flex items-center gap-3 border-b border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <span className="min-w-0 flex-1">{richModeUnsupportedMessage}</span>
              {/* Why: unsupported syntax now falls back to preview; lifting it stays the user's call. */}
              <OpenRichAnywayButton onClick={() => setSizeOverride(activeFile.id, true)} />
            </div>
          ) : null}
          {/* Use preview when TipTap cannot safely own the document. */}
          <div className="min-h-0 flex-1">
            <MarkdownPreview
              key={`${viewStateScopeId}:${editorViewStateKey}`}
              content={currentContent}
              filePath={activeFile.filePath}
              sourceFileId={activeFile.id}
              sourceWorktreeId={activeFile.worktreeId}
              sourceRelativePath={activeFile.relativePath}
              sourceRuntimeEnvironmentId={activeFile.runtimeEnvironmentId}
              scrollCacheKey={`${editorViewStateKey}:preview`}
              focusPane={{ file: activeFile, viewStateId: viewStateScopeId }}
              initialAnchor={pendingAnchor?.anchor ?? null}
              onInitialAnchorSettled={settlePendingAnchor}
              showTableOfContents={showMarkdownTableOfContents}
              onCloseTableOfContents={onCloseMarkdownTableOfContents}
              markdownAnnotationsEnabled={markdownAnnotationsEnabled}
              {...markdownDocuments.previewProps}
            />
          </div>
        </div>
      </MarkdownReaderFrame>
    )
  }
  return <div className="h-full min-h-0">{monacoEditor}</div>
}

function OpenRichAnywayButton({ onClick }: { onClick: () => void }): React.JSX.Element {
  const t = useTranslate()
  return (
    <Button type="button" variant="outline" size="xs" className="shrink-0" onClick={onClick}>
      {t('editor.richMarkdown.openAnyway', 'Open anyway')}
    </Button>
  )
}

function RichModeOverrideBanner(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex items-start gap-2 border-b border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
      <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {t(
          'editor.richMarkdown.overrideActive',
          'Rich editing was turned on for a file it cannot round-trip. Saving from here can rewrite or drop the HTML, reference-style links, or footnotes it contains.'
        )}
      </span>
    </div>
  )
}
