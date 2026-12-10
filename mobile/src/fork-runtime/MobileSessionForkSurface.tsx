// Fork scopes wrap the upstream surface from outside, so that file stays an untouched mirror.
import { MobileSessionFileAttachmentsScope } from '../file-attachment-upload/MobileSessionFileAttachmentsScope'
import { MobileSessionContinuationScope } from '../session-continuation/MobileSessionContinuationSheet'
import { MobileSessionLinkScope } from '../session-status-bot-wake/MobileSessionLinkScope'
import { MobileSessionSurface as UpstreamMobileSessionSurface } from '../session/MobileSessionSurface'
import type { MobileSessionController } from '../session/use-mobile-session-controller'

export function MobileSessionSurface({
  controller
}: {
  controller: MobileSessionController
}): React.JSX.Element {
  return (
    <MobileSessionContinuationScope controller={controller}>
      <MobileSessionFileAttachmentsScope files={controller.fileAttachments}>
        <MobileSessionLinkScope controller={controller}>
          <UpstreamMobileSessionSurface controller={controller} />
        </MobileSessionLinkScope>
      </MobileSessionFileAttachmentsScope>
    </MobileSessionContinuationScope>
  )
}
