import { useCallback, useEffect, useRef, useState } from 'react'
import {
  MobileArtifactShareFailureDetails,
  MobileArtifactShareResult,
  type MobileArtifactShareRequest
} from '../../../src/shared/self-hosted-artifacts/mobile-artifact-share'
import { ARTIFACT_SHARE_ERROR_CODES as codes } from '../../../src/shared/self-hosted-artifacts/artifact-share-errors'
import { isTerminalArtifactGrantError } from '../files/terminal-artifacts/terminal-artifact-grant-error'
import {
  refreshTerminalArtifactSourceAfterGrantFailure,
  type MobileTerminalArtifactPreviewSource
} from '../files/terminal-artifacts/mobile-terminal-artifact-grant-refresh'
import type { MobileFilePreviewSource } from '../files/preview/mobile-file-preview-request'
import { isFloatingWorkspaceWorktreeId } from '../session/floating-workspace'
import { mobileTaskFilePath } from '../files/session-documents/mobile-task-file-path'
import { useOptionalRouteCapability } from '../worktree/execution-hosts/use-route-capability'
import { useWorkspaceClient } from '../worktree/execution-hosts/use-workspace-client'
import { defineRpcOperation, runRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'
import { RpcRefusedError } from '../transport/rpc/rpc-refused-error'
import { isMobileMethodUnavailableError } from '../transport/rpc/mobile-method-unavailable'
import { useMobileTranslation } from '../i18n/use-mobile-translation'

const operation = defineRpcOperation({
  name: 'artifact-share.mobile-file',
  method: 'artifactShare.mobileFile',
  acceptance: 'require-result-or-throw-message',
  barrier: 'on-settle',
  read: rpcResultVariant('mobile-file-share', MobileArtifactShareResult)
})

export type ShareSource =
  | MobileFilePreviewSource
  | { source: 'chatAttachment'; worktreeId: string; absolutePath: string }
  | {
      source: 'session'
      worktreeId: string
      relativePath: string
      filePath: string
      markdownTabId?: string
    }

type Action =
  | { action: 'lookup' }
  | { action: 'share'; rootPath: string }
  | { action: 'stop'; token: string }

function grantExpired(error: unknown): error is RpcRefusedError {
  return (
    error instanceof RpcRefusedError &&
    isTerminalArtifactGrantError(`${error.code} ${error.message}`)
  )
}

function shareError(
  t: ReturnType<typeof useMobileTranslation>,
  failure: unknown,
  result: MobileArtifactShareResult | null
) {
  if (!failure && (!result || result.service === 'serving')) {
    return null
  }
  if (grantExpired(failure)) {
    return t('lanShare.expired', 'File access expired. Retry to renew it.')
  }
  const refusal = failure instanceof RpcRefusedError ? failure : null
  if (
    refusal &&
    (isMobileMethodUnavailableError(refusal.code, refusal.message) ||
      refusal.code === codes.hostOutdated)
  ) {
    return t('lanShare.update', 'Update Orca on the host to share links.')
  }
  const details = refusal ? MobileArtifactShareFailureDetails.safeParse(refusal.data).data : result
  switch (refusal?.code ?? result?.service ?? 'unknown') {
    case codes.sharingDisabled:
    case 'sharing-off':
      return t('lanShare.off', 'Turn on local network sharing in Artifacts settings on the host.')
    case codes.portConflict:
    case 'port-conflict':
      return details?.port
        ? t('lanShare.conflictPort', 'Port {{port}} on the host is in use.', { port: details.port })
        : t('lanShare.conflict', 'The sharing port on the host is in use.')
    case codes.serveFailed:
    case 'failed':
      if (details?.reason) {
        return t('lanShare.serviceFailed', 'Sharing failed on the host: {{reason}}', {
          reason: details.reason
        })
      }
      break
    case codes.pathDenied:
      return t(
        'lanShare.denied',
        'The host can’t share this file. Check its location and access permissions.'
      )
    case codes.notFound:
      return t(
        'lanShare.changed',
        'This link has changed or stopped working. Retry to check its status.'
      )
    case codes.orcaNotRunning:
    case codes.hostUnreachable:
    case codes.unsupportedHost:
      break
    default:
      if (failure) {
        return t('lanShare.failed', 'Couldn’t check sharing. Try again.')
      }
  }
  return t('lanShare.unavailable', 'The host’s sharing service is unavailable.')
}

export function useFileShare(
  hostId: string,
  initialSource: ShareSource,
  onSourceRefreshed?: (source: MobileTerminalArtifactPreviewSource) => void
) {
  const t = useMobileTranslation()
  const { client, state, workspaceServer } = useWorkspaceClient(hostId)
  const taskFolders = useOptionalRouteCapability('mobile.task-folders.v1')
  const sourceRef = useRef(initialSource)
  const [result, setResult] = useState<MobileArtifactShareResult | null>(null)
  const [busy, setBusy] = useState<Action['action'] | null>('lookup')
  const [failure, setFailure] = useState<unknown>(null)
  const pending = useRef<AbortController | null>(null)
  const connected = state === 'connected' && client !== null

  const request = useCallback(
    async (action: Action, retryFailure?: unknown) => {
      if (pending.current || !connected || client.getState() !== 'connected') {
        return
      }
      const controller = new AbortController()
      const { signal } = controller
      pending.current = controller
      setBusy(action.action)
      setFailure(null)
      let source = sourceRef.current
      const worktree = 'id:' + source.worktreeId
      try {
        if (
          action.action === 'lookup' &&
          source.source === 'terminalArtifact' &&
          grantExpired(retryFailure)
        ) {
          const refreshed = await refreshTerminalArtifactSourceAfterGrantFailure(
            client,
            source,
            retryFailure,
            {
              signal,
              isCurrent: () => client.getState() === 'connected' && pending.current === controller
            }
          )
          if (!refreshed) {
            throw retryFailure
          }
          source = refreshed
          sourceRef.current = refreshed
          onSourceRefreshed?.(refreshed)
        }
        const target =
          source.source === 'session' && source.markdownTabId
            ? { worktree, markdownTabId: source.markdownTabId, expectedFilePath: source.filePath }
            : source.source === 'terminalArtifact'
              ? { worktree, absolutePath: source.absolutePath, grantId: source.grantId }
              : source.source === 'chatAttachment'
                ? { worktree, chatAttachmentPath: source.absolutePath }
                : {
                    worktree,
                    relativePath:
                      source.source === 'session' &&
                      taskFolders &&
                      !isFloatingWorkspaceWorktreeId(source.worktreeId)
                        ? await mobileTaskFilePath(
                            client,
                            source.worktreeId,
                            source.relativePath,
                            source.filePath
                          )
                        : source.relativePath
                  }
        signal.throwIfAborted()
        if (client.getState() !== 'connected') {
          return
        }
        const params: MobileArtifactShareRequest = { ...target, ...action }
        const answer = await runRpcOperation(client, operation, params, {
          signal,
          failWhenDisconnected: true
        })
        if (!signal.aborted) {
          setResult(answer)
        }
      } catch (error) {
        if (!signal.aborted) {
          setResult(null)
          setFailure(error)
        }
      } finally {
        if (pending.current === controller) {
          pending.current = null
          setBusy(null)
        }
      }
    },
    [client, connected, onSourceRefreshed, taskFolders]
  )

  useEffect(() => {
    setResult(null)
    void request({ action: 'lookup' })
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [request])

  return {
    result: connected ? result : null,
    host: workspaceServer?.name || result?.hostLabel,
    error: connected
      ? shareError(t, failure, result)
      : t('common.waitingForHost', 'Waiting for host…'),
    retry: () => request({ action: 'lookup' }, failure),
    connected,
    busy,
    request
  }
}
