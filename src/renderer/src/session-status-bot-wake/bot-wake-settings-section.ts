import { BellRing } from 'lucide-react'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '@/components/settings/search/settings-search-keywords'
import type { SettingsNavSection } from '@/components/settings/navigation/settings-navigation-types'

export const SESSION_STATUS_BOT_WAKE_SECTION_ID = 'session-status-bot-wake'

export function getSessionStatusBotWakeTitle(): string {
  return translate('sessionStatusBotWake.settings.title', 'Session alerts for a bot')
}

export function getSessionStatusBotWakeDescription(): string {
  return translate(
    'sessionStatusBotWake.settings.description',
    'Tell one of your bots when a session you opened stops and you have not looked at it.'
  )
}

const getSearchEntries = createLocalizedCatalog(() => [
  {
    title: getSessionStatusBotWakeTitle(),
    description: getSessionStatusBotWakeDescription(),
    keywords: [
      ...translateSearchKeyword('sessionStatusBotWake.settings.keywordBot', 'bot'),
      ...translateSearchKeyword('sessionStatusBotWake.settings.keywordWake', 'wake'),
      ...translateSearchKeyword('sessionStatusBotWake.settings.keywordQuietHours', 'quiet hours')
    ]
  }
])

/** Listed after the upstream workflow sections; a browser client configures its host with the CLI. */
export function getSessionStatusBotWakeSettingsSections(
  isWebClient: boolean
): SettingsNavSection[] {
  return isWebClient
    ? []
    : [
        {
          id: SESSION_STATUS_BOT_WAKE_SECTION_ID,
          title: getSessionStatusBotWakeTitle(),
          description: getSessionStatusBotWakeDescription(),
          icon: BellRing,
          searchEntries: getSearchEntries(),
          group: 'workflows'
        }
      ]
}
