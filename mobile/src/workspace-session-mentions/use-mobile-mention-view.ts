import { useEffect, useMemo, useState } from 'react'
import { mentionViewFrameSchema } from '../../../src/shared/workspace-session-mentions/contracts'
import type { MentionHost } from './MobileMentionHost'

export function useMobileMentionView(host: MentionHost | null) {
  const [grant, setGrant] = useState<{ host: MentionHost; viewId?: string } | null>(null)
  useEffect(() => {
    if (!host?.connected || !host.supported || host.client?.getState() !== 'connected') {
      return
    }
    let active = true
    const close = host.client.subscribe(
      'workspaceMentions.openView',
      { source: host.source },
      (frame) => {
        if (active) {
          setGrant({ host, viewId: mentionViewFrameSchema.safeParse(frame).data?.viewId })
        }
      }
    )
    return () => {
      active = false
      close()
      setGrant(null)
    }
  }, [host])
  const source = useMemo(
    () =>
      host && grant?.host === host && grant.viewId
        ? { ...host.source, viewId: grant.viewId }
        : null,
    [host, grant]
  )
  return { source, failed: !!host && grant?.host === host && !grant.viewId }
}
