import type { RuntimeRpcTarget } from '@/runtime/rpc/environment-revisions/runtime-target-pairing'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'

const remoteListeners = new Set<(environmentId: string, sessionId: string | null) => void>()

export function publishSessionNotesChanged(environmentId: string, sessionId: string | null) {
  for (const listener of remoteListeners) {
    listener(environmentId, sessionId)
  }
}

export function subscribeToNoteChanges(
  target: RuntimeRpcTarget,
  onChange: (sessionId: string | null) => void
): () => void {
  if (target.kind === 'environment') {
    const listener = (environmentId: string, sessionId: string | null) => {
      if (target.environmentId === environmentId) {
        onChange(sessionId)
      }
    }
    remoteListeners.add(listener)
    return () => remoteListeners.delete(listener)
  }

  const stream = subscribeRuntimeRpc(
    target,
    'runtime.clientEvents.subscribe',
    {},
    {
      onEvent(frame) {
        if (!frame || typeof frame !== 'object' || !('type' in frame)) {
          return
        }
        if (frame.type === 'ready') {
          onChange(null)
        } else if (
          frame.type === 'sessionNotesChanged' &&
          'sessionId' in frame &&
          typeof frame.sessionId === 'string'
        ) {
          onChange(frame.sessionId)
        }
      },
      onError() {},
      onClose() {}
    }
  )
  void stream.catch(() => {})
  return () => {
    void stream.then(
      (subscription) => subscription.unsubscribe(),
      () => {}
    )
  }
}
