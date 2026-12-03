import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'

type Listener = (environmentId: string | null, worktreeId: string | null) => void
const listeners = new Set<Listener>()
let localReaders = 0
let localStream: Promise<{ unsubscribe: () => void }> | undefined

export function publishWorkspaceMentionChange(
  environmentId: string | null,
  worktreeId: string | null
) {
  for (const listener of listeners) {
    listener(environmentId, worktreeId)
  }
}

export function onWorkspaceMentionChange(
  environmentId: string | null,
  worktreeId: string,
  read: () => void
) {
  const listener: Listener = (host, workspace) => {
    if (host === environmentId && (!workspace || workspace === worktreeId)) {
      read()
    }
  }
  listeners.add(listener)
  if (environmentId === null && ++localReaders === 1) {
    localStream = subscribeRuntimeRpc(
      { kind: 'local' },
      'runtime.clientEvents.subscribe',
      {},
      {
        onEvent(frame) {
          if (!frame || typeof frame !== 'object' || !('type' in frame)) {
            return
          }
          if (frame.type === 'ready') {
            publishWorkspaceMentionChange(null, null)
          }
          if (
            frame.type === 'workspaceMentionsChanged' &&
            'worktreeId' in frame &&
            typeof frame.worktreeId === 'string'
          ) {
            publishWorkspaceMentionChange(null, frame.worktreeId)
          }
        },
        onError() {},
        onClose() {}
      }
    )
    void localStream.catch(() => {})
  }
  return () => {
    listeners.delete(listener)
    if (environmentId === null && --localReaders === 0) {
      void localStream?.then(
        (stream) => stream.unsubscribe(),
        () => {}
      )
      localStream = undefined
    }
  }
}
