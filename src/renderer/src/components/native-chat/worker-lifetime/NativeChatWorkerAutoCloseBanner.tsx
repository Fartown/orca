import { useMemo } from 'react'
import { useWorkerAutoClose } from '@/runtime/agent-orchestration/worker-auto-close'
import { useTranslate } from '@/i18n/use-translate'
import { PaneTopBanner } from '../../terminal-pane/appearance/pane-top-banner/PaneTopWarningBanner'
import { workerAutoCloseBannerProps } from '../../terminal-pane/worker-lifetime/worker-auto-close-banner'
import type { NativeChatStructuredViewProps } from '../native-chat-view-types'
import { chatPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'

/** A temporary orchestration worker chat's banner, as a terminal worker shows it, above the messages. */
export function NativeChatWorkerAutoCloseBanner({
  pane: { sessionId, target: chatTarget, isVisible }
}: {
  pane: Pick<NativeChatStructuredViewProps, 'sessionId' | 'target' | 'isVisible'>
}): React.JSX.Element | null {
  const t = useTranslate()
  const environmentId = chatTarget.kind === 'local' ? null : (chatTarget.environmentId ?? null)
  const target = useMemo(
    () =>
      environmentId !== null
        ? { kind: 'environment' as const, environmentId }
        : { kind: 'local' as const },
    [environmentId]
  )
  const subject = useMemo(() => ({ sessionId }), [sessionId])
  const { state, nowMs, keepOpen } = useWorkerAutoClose(
    target,
    subject,
    chatPaneKey(sessionId),
    isVisible
  )
  const banner = workerAutoCloseBannerProps(state, nowMs, keepOpen, t, environmentId)
  // A native pane header floats up to five 18px actions over the end of this row.
  return banner ? (
    <PaneTopBanner
      {...banner}
      className="shrink-0 px-2 font-(family-name:--font-sans) [.pane-title-bar+&]:pr-[calc(5*18px+0.5rem)]"
    />
  ) : null
}
