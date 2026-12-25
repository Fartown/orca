import { isRuntimePathAbsolute } from '../../../src/shared/file-access/cross-platform-path'
import { MOBILE_ARTIFACT_SHARE_DOCUMENT_PATTERN } from '../../../src/shared/self-hosted-artifacts/mobile-artifact-share'
import type { MobileSessionController } from '../session/use-mobile-session-controller'
import { MobileArtifactShareButton } from './MobileArtifactShareButton'

export function sessionArtifactShareButton(
  controller: MobileSessionController,
  press: (action: () => void) => () => void
) {
  const { activeSessionTab: tab, hostId, worktreeId } = controller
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
  const doc = controller.markdownDocs.get(tab.id)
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
