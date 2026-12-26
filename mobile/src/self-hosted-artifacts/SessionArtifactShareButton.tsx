import { isRuntimePathAbsolute } from '../../../src/shared/file-access/cross-platform-path'
import { MOBILE_ARTIFACT_SHARE_DOCUMENT_PATTERN } from '../../../src/shared/self-hosted-artifacts/mobile-artifact-share'
import type { MobileSessionGroups } from '../session/mobile-session-groups'
import { MobileArtifactShareButton } from './MobileArtifactShareButton'

export function sessionArtifactShareButton(
  controller: Pick<MobileSessionGroups, 'route' | 'selection' | 'documents'>,
  press: (action: () => void) => () => void
) {
  const { activeSessionTab: tab } = controller.selection
  const { hostId, worktreeId } = controller.route
  if (
    !tab ||
    (tab.type !== 'markdown' && tab.type !== 'file') ||
    !hostId ||
    !worktreeId ||
    !tab.relativePath ||
    !MOBILE_ARTIFACT_SHARE_DOCUMENT_PATTERN.test(tab.relativePath) ||
    (tab.type === 'file' && (tab.mode === 'diff' || tab.diffSource))
  ) {
    return null
  }
  const doc = controller.documents.markdownDocs.get(tab.id)
  return (
    <MobileArtifactShareButton
      key={JSON.stringify([hostId, worktreeId, tab.id, tab.filePath, tab.relativePath])}
      hostId={hostId}
      press={press}
      source={{
        source: 'session',
        worktreeId,
        relativePath: tab.relativePath,
        filePath: tab.filePath,
        markdownTabId:
          tab.type === 'markdown' && isRuntimePathAbsolute(tab.relativePath) ? tab.id : undefined
      }}
      unsaved={tab.isDirty || (doc?.status === 'ready' && doc.isDirty)}
    />
  )
}
