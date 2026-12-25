import { useCallback, useEffect, useRef, useState } from 'react'
import {
  MobileArtifactShareResult,
  type MobileArtifactShareRequest
} from '../../../src/shared/self-hosted-artifacts/mobile-artifact-share'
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
  | { source: 'session'; worktreeId: string; relativePath: string; filePath: string }

type Action =
  | { action: 'lookup' }
  | { action: 'share'; rootPath: string }
  | { action: 'stop'; token: string }

export function useFileShare(hostId: string, initialSource: ShareSource) {
  const t = useMobileTranslation()
  const { client, state, workspaceServer } = useWorkspaceClient(hostId)
  const taskFolders = useOptionalRouteCapability('mobile.task-folders.v1')
  const [source] = useState(initialSource)
  const [result, setResult] = useState<MobileArtifactShareResult | null>(null)
  const [busy, setBusy] = useState<Action['action'] | null>('lookup')
  const [failure, setFailure] = useState<unknown>(null)
  const pending = useRef<AbortController | null>(null)
  const connected = state === 'connected' && client !== null

  const request = useCallback(
    async (action: Action) => {
      if (pending.current || !connected || client.getState() !== 'connected') {
        return
      }
      const controller = new AbortController()
      const { signal } = controller
      pending.current = controller
      setBusy(action.action)
      setFailure(null)
      const worktree = 'id:' + source.worktreeId
      try {
        const target =
          source.source === 'terminalArtifact'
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
    [client, connected, source, taskFolders]
  )

  useEffect(() => {
    setResult(null)
    void request({ action: 'lookup' })
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [request])

  let error = null
  if (!connected) {
    error = t('common.waitingForHost', 'Waiting for host…')
  } else if (
    failure instanceof RpcRefusedError &&
    isMobileMethodUnavailableError(failure.code, failure.message)
  ) {
    error = t('lanShare.update', 'Update Orca on the host to share links.')
  } else if (failure) {
    error =
      failure instanceof RpcRefusedError
        ? failure.message
        : t('lanShare.failed', 'Couldn’t check sharing. Try again.')
  } else if (result && result.service !== 'serving') {
    error =
      result.service === 'sharing-off'
        ? t('lanShare.off', 'Turn on local network sharing in Artifacts settings on the host.')
        : result.service === 'port-conflict'
          ? t('lanShare.conflict', 'The sharing port on the host is in use.')
          : t('lanShare.unavailable', 'The host’s sharing service is unavailable.')
  }
  return {
    result: connected ? result : null,
    host: workspaceServer?.name || result?.hostLabel,
    error,
    connected,
    busy,
    request
  }
}
