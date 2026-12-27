import { useCallback, useMemo, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { useDiffCommentView } from '@/components/diff-comments/use-diff-comment-owner'
import { NotesSendMenu } from '@/components/editor/review-note-delivery/NotesSendMenu'
import { SendNotesSlot } from '@/components/editor/review-note-delivery/SendNotesButton'
import { getReachableRuntimeEnvironmentIds } from '@/app-shell/ipc-events/runtime-events/runtime-environment-subscription-selection'
import { useTranslate } from '@/i18n/use-translate'
import type { DocPreviewGrantHandle } from '@/lib/browser/documents/doc-preview-grants'
import {
  sortMarkdownReviewNotes,
  type MarkdownReviewNote
} from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { joinPath } from '@/lib/path'
import { readRuntimeFileContent } from '@/runtime/files/reads/runtime-file-read-client'
import { lazyWorktreeHostFoldsUnicodeSpellings } from '@/runtime/hosts/platform/worktree-host-folds-unicode-spellings'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store/index'
import {
  diffCommentOwnerKey,
  type DiffCommentOwner
} from '@/store/slices/diff-comments/diff-comment-owner'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { selectWorkspaceByHostTarget } from '@/store/workspaces/selection/workspace-host-target'
import {
  parseDocPreviewUrl,
  type DocPreviewFileFailure
} from '../../../../../shared/document-preview/doc-preview-scheme'
import { relativePathInsideRoot } from '../../../../../shared/file-access/cross-platform-path'
import { isUnsentNote } from '../../../../../shared/markdown-reader/note-thread'
import { formatDiffComments } from '../../../../../shared/file-review/diff-comments-format'
import { pathSpellingMatcher } from '../../../../../shared/git/status/git-path-decoration'
import { hostWorktreeTarget } from '../../../../../shared/worktree/host-qualified-identity'
import { moveHtmlPosition } from '../../../../../shared/self-hosted-artifacts/html-anchor'
import type { ShareCommentDraft } from '../share-viewer/share-viewer-comments-state'
import { HtmlCommentPanel, type HtmlCommentItem } from './HtmlCommentPanel'

type PreviewFile = {
  worktreeId: string
  filePath: string
  webviewRef: RefObject<Electron.WebviewTag | null>
}

export function htmlCommentsPortal(
  viewport: { container: HTMLDivElement } | null,
  page: { worktreeId: string; loading: boolean; loadError?: unknown },
  webviewRef: RefObject<Electron.WebviewTag | null>,
  documentGeneration: number,
  file: { filePath: string } | null
): React.ReactPortal | null {
  if (!viewport || !file || page.loading || page.loadError) {
    return null
  }
  return createPortal(
    <LocalHtmlPreviewComments
      key={documentGeneration}
      webviewRef={webviewRef}
      worktreeId={page.worktreeId}
      filePath={file.filePath}
    />,
    viewport.container
  )
}

// A file: URL always names this computer, including in a browser pane on a remote workspace.
function LocalHtmlPreviewComments(props: PreviewFile): React.JSX.Element | null {
  const root = useAppStoreFields(
    ['worktreesByRepo', 'folderWorkspaces', 'projectGroups', 'repos'],
    (state) =>
      selectWorkspaceByHostTarget(
        state,
        hostWorktreeTarget({ id: props.worktreeId, hostId: 'local' })
      )?.path
  )
  const relativePath = root && relativePathInsideRoot(root, props.filePath)
  return relativePath ? (
    <HtmlPreviewComments {...props} relativePath={relativePath} runtimeEnvironmentId={null} />
  ) : null
}

export function HtmlDocComments({
  previewDocument: { worktreeId, filePath },
  webviewRef,
  grant,
  history: { currentUrl },
  documentGeneration,
  failures
}: {
  previewDocument: Pick<PreviewFile, 'worktreeId' | 'filePath'>
  webviewRef: RefObject<Electron.WebviewTag | null>
  grant: DocPreviewGrantHandle | null
  history: { currentUrl: string }
  documentGeneration: number
  failures: readonly DocPreviewFileFailure[]
}): React.JSX.Element | null {
  if (!grant) {
    return null
  }
  const { owner, requestBase, entryRelativePath } = grant.location
  const current = parseDocPreviewUrl(currentUrl)
  if (
    current?.grantId !== grant.grantId ||
    owner.fileAccess ||
    owner.worktreeSelector !== toRuntimeWorktreeSelector(worktreeId) ||
    owner.worktreeRoot !== requestBase ||
    relativePathInsideRoot(requestBase, filePath) !== entryRelativePath
  ) {
    return null
  }
  // Following a sibling link changes the displayed file without replacing the original grant.
  const relativePath = current.relativePath || entryRelativePath
  if (failures.some((failure) => failure.relativePath === relativePath)) {
    return null
  }
  return (
    <HtmlPreviewComments
      key={documentGeneration}
      webviewRef={webviewRef}
      worktreeId={worktreeId}
      filePath={joinPath(requestBase, relativePath)}
      relativePath={relativePath}
      runtimeEnvironmentId={owner.environmentId}
    />
  )
}

function matchesPreviewHost(owner: DiffCommentOwner, environmentId: string | null): boolean {
  if (owner.kind === 'folder') {
    return (
      owner.runtimeEnvironmentId === environmentId &&
      (environmentId !== null || owner.executionHostId === 'local')
    )
  }
  const { endpoint, at } = owner.authority
  return endpoint.kind === 'environment'
    ? endpoint.environmentId === environmentId
    : environmentId === null && at === 'local'
}

function isReachable(environmentId: string | null): boolean {
  return (
    environmentId === null ||
    getReachableRuntimeEnvironmentIds(useAppStore.getState()).includes(environmentId)
  )
}

function HtmlPreviewComments({
  worktreeId,
  filePath,
  webviewRef,
  relativePath,
  runtimeEnvironmentId
}: PreviewFile & {
  relativePath: string
  runtimeEnvironmentId: string | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const { owner, comments } = useDiffCommentView(worktreeId, { runtimeEnvironmentId })
  const notes = useMemo(() => {
    const matches = pathSpellingMatcher(
      relativePath,
      lazyWorktreeHostFoldsUnicodeSpellings(worktreeId)
    )
    return sortMarkdownReviewNotes(
      (comments ?? []).filter(
        (note): note is MarkdownReviewNote => note.source === 'markdown' && matches(note.filePath)
      )
    )
  }, [comments, relativePath, worktreeId])
  const items = useMemo<HtmlCommentItem[]>(
    () =>
      notes.map((note) => ({
        id: note.id,
        body: note.body,
        quote: note.selectedText,
        startLine: note.startLine ?? note.lineNumber,
        endLine: note.lineNumber,
        anchorContext: note.htmlAnchor,
        createdAt: new Date(note.createdAt).toISOString(),
        updatedAt: note.updatedAt ? new Date(note.updatedAt).toISOString() : undefined,
        privateRevision: note,
        sentAt: note.sentAt
      })),
    [notes]
  )
  const loadSource = useCallback(async () => {
    if (!isReachable(runtimeEnvironmentId)) {
      throw new Error('Preview host is offline')
    }
    const result = await readRuntimeFileContent({
      target: runtimeTargetForOwnerEnvironment(runtimeEnvironmentId),
      worktreeId,
      filePath,
      relativePath
    })
    if (result.isBinary) {
      throw new Error('Preview source is not text')
    }
    return result.content
  }, [runtimeEnvironmentId, worktreeId, filePath, relativePath])
  if (
    !owner ||
    !comments ||
    !matchesPreviewHost(owner, runtimeEnvironmentId) ||
    !/\.html?$/i.test(relativePath) ||
    relativePath
      .split(/[\\/]/)
      .some((part) => !part || part === '.' || part === '..' || part.includes('\0'))
  ) {
    return null
  }

  const submit = async (
    body: string,
    draft: ShareCommentDraft,
    operation: string
  ): Promise<{ id: string } | 'local'> => {
    if (!isReachable(runtimeEnvironmentId) || !body.trim()) {
      return 'local'
    }
    const { startLine, endLine } = draft.range
    const added = await appStoreActions.addDiffComment(
      owner,
      {
        worktreeId,
        filePath: relativePath,
        source: 'markdown',
        selectedText: draft.quote,
        htmlAnchor: draft.anchorContext ?? {},
        ...(startLine !== endLine ? { startLine } : {}),
        lineNumber: endLine,
        body: body.trim(),
        side: 'modified'
      },
      operation
    )
    return added ?? 'local'
  }
  const unavailable = () => {
    toast.error(t('auto.components.editor.diffCommentSaveFailed', 'Failed to save comment'))
    return false
  }
  const key = diffCommentOwnerKey(owner)
  return (
    <HtmlCommentPanel
      key={JSON.stringify([key, relativePath])}
      file={JSON.stringify([key, relativePath])}
      webviewRef={webviewRef}
      comments={items}
      loadSource={loadSource}
      onSubmit={submit}
      onEdit={async (previous, body, position) => {
        const { id, privateRevision } = previous
        if (!privateRevision || !isReachable(runtimeEnvironmentId)) {
          return unavailable()
        }
        if (!position) {
          return appStoreActions.updateDiffComment(owner, id, body, undefined, privateRevision)
        }
        const next = moveHtmlPosition(previous, {
          ...position.range,
          quote: position.quote,
          anchorContext: position.anchorContext
        })
        return appStoreActions.updateDiffComment(
          owner,
          id,
          body,
          {
            startLine: next.startLine !== next.endLine ? next.startLine : undefined,
            lineNumber: next.endLine,
            selectedText: next.quote,
            htmlAnchor: next.anchorContext
          },
          privateRevision
        )
      }}
      onDelete={async ({ id, privateRevision }) =>
        privateRevision && isReachable(runtimeEnvironmentId)
          ? appStoreActions.deleteDiffCommentsByIds(owner, [id], [privateRevision])
          : unavailable()
      }
      actions={
        <SendNotesSlot fitContent>
          <NotesSendMenu
            owner={owner}
            worktreeId={worktreeId}
            groupId={worktreeId}
            modeIdParts={['html-notes', key, relativePath]}
            batchTrigger={{ size: 'sm' }}
            scopes={[
              {
                id: 'all',
                label: t('auto.components.editor.MarkdownPreview.ddf087d12e', 'All unsent notes'),
                notes: notes.filter(isUnsentNote),
                formatPrompt: formatDiffComments
              }
            ]}
            onDelivered={(sent) => void appStoreActions.clearDeliveredDiffComments(owner, sent)}
          />
        </SendNotesSlot>
      }
    />
  )
}
