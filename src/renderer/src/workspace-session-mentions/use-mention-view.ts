import { useEffect, useMemo, useState } from 'react'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import { mentionViewFrameSchema } from '../../../shared/workspace-session-mentions/contracts'
import type { MentionHost } from './mention-host'

/** One host-owned source grant for this mounted, visible composer. */
export function useMentionView(host: MentionHost | null): MentionHost | null {
  const [received, setReceived] = useState<{ host: MentionHost; viewId?: string } | null>(null)
  useEffect(() => {
    if (!host || host.state !== 'ready') {
      return
    }
    let active = true
    let close: (() => void) | undefined
    const lost = (): void => {
      if (active) {
        setReceived({ host })
      }
    }
    void subscribeRuntimeRpc(
      host.target,
      'workspaceMentions.openView',
      { source: host.source },
      {
        onEvent(frame) {
          if (!active) {
            return
          }
          const grant = mentionViewFrameSchema.safeParse(frame)
          setReceived({ host, viewId: grant.success ? grant.data.viewId : undefined })
        },
        onError: lost,
        onClose: lost
      },
      { wake: false }
    ).then((subscription) => {
      close = subscription.unsubscribe
      if (!active) {
        close()
      }
    }, lost)
    return () => {
      active = false
      close?.()
    }
  }, [host])
  return useMemo(() => {
    if (!host || host.state !== 'ready') {
      return host
    }
    if (received?.host !== host) {
      return { ...host, state: 'loading' }
    }
    if (!received.viewId) {
      return { ...host, state: 'failed' }
    }
    return { ...host, source: { ...host.source, viewId: received.viewId } }
  }, [host, received])
}
