import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { SettingsSection } from '@/components/settings/section-layout/SettingsSection'
import type { SettingsRenderContext } from '@/components/settings/page/settings-render-context'
import {
  getSessionStatusBotWakeDescription,
  getSessionStatusBotWakeTitle,
  SESSION_STATUS_BOT_WAKE_SECTION_ID
} from './bot-wake-settings-section'
import { SessionStatusBotWakeSettings } from './SessionStatusBotWakeSettings'

export function renderSessionStatusBotWakeSettingsSection(
  context: SettingsRenderContext
): React.JSX.Element | null {
  if (isWebClientLocation()) {
    return null
  }
  const { navigation, view } = context
  return (
    <SettingsSection
      id={SESSION_STATUS_BOT_WAKE_SECTION_ID}
      title={getSessionStatusBotWakeTitle()}
      description={getSessionStatusBotWakeDescription()}
      searchEntries={navigation.getSectionSearchEntries(SESSION_STATUS_BOT_WAKE_SECTION_ID)}
    >
      {view.isSectionMounted(SESSION_STATUS_BOT_WAKE_SECTION_ID) ? (
        <SessionStatusBotWakeSettings />
      ) : null}
    </SettingsSection>
  )
}
