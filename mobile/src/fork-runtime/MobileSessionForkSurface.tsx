// Fork scopes wrap the upstream surface from outside, so that file stays an untouched mirror.
import { MobileSessionFileAttachmentsScope } from '../file-attachment-upload/MobileSessionFileAttachmentsScope'
import { MobileSessionContinuationScope } from '../session-continuation/MobileSessionContinuationSheet'
import { MobileSessionLinkScope } from '../session-status-bot-wake/MobileSessionLinkScope'
import { MobileSessionSurface as UpstreamMobileSessionSurface } from '../session/MobileSessionSurface'
import type { MobileSessionGroups } from '../session/mobile-session-groups'

export function MobileSessionSurface({
  controller
}: {
  controller: MobileSessionGroups
}): React.JSX.Element {
  return (
    <MobileSessionContinuationScope controller={controller}>
      <MobileSessionFileAttachmentsScope files={controller.attachments.fileAttachments}>
        <MobileSessionLinkScope controller={controller}>
          <UpstreamMobileSessionSurface controller={controller} />
        </MobileSessionLinkScope>
      </MobileSessionFileAttachmentsScope>
    </MobileSessionContinuationScope>
  )
}
