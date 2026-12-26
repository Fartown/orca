import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translate } from '@/i18n/i18n'
import { searchKeywords } from '@/components/settings/search/settings-search-keywords'

export const getLanArtifactsSettingsSearchEntries = createLocalizedCatalog(() => [
  {
    title: translate(
      'auto.components.selfHostedArtifacts.settings.allowSharing',
      'Share on local network from this computer'
    ),
    description: translate(
      'auto.components.selfHostedArtifacts.settings.allowSharingSearchDescription',
      'Let this computer serve links to files in its workspaces while Orca is open.'
    ),
    keywords: searchKeywords([
      ['auto.components.settings.artifacts.keywordArtifacts', 'artifacts'],
      ['auto.components.settings.artifacts.keywordShare', 'share'],
      ['auto.components.selfHostedArtifacts.settings.keywordLocalNetwork', 'local network'],
      [
        'auto.components.selfHostedArtifacts.settings.keywordLan',
        'LAN',
        {
          englishOnly: true
        }
      ],
      ['auto.components.settings.artifacts.keywordPermission', 'permission']
    ])
  },
  {
    title: translate('auto.components.settings.artifacts.showButton', 'Show Artifacts Button'),
    description: translate(
      'auto.components.settings.artifacts.showButtonDescription',
      'Show the Artifacts shortcut in the sidebar.'
    ),
    keywords: searchKeywords([
      ['auto.components.settings.artifacts.keywordArtifacts', 'artifacts'],
      ['auto.components.settings.artifacts.keywordShare', 'share'],
      ['auto.components.settings.artifacts.keywordHtml', 'HTML'],
      ['auto.components.settings.artifacts.keywordMarkdown', 'Markdown']
    ])
  },
  {
    title: translate(
      'auto.components.selfHostedArtifacts.settings.statusLabel',
      'Share service on this computer'
    ),
    description: translate(
      'auto.components.selfHostedArtifacts.settings.serviceSearchDescription',
      'Check the share service and change the IP address or port that links use.'
    ),
    keywords: searchKeywords([
      ['auto.components.selfHostedArtifacts.settings.keywordPort', 'port'],
      [
        'auto.components.selfHostedArtifacts.settings.keywordIp',
        'IP',
        {
          englishOnly: true
        }
      ],
      ['auto.components.selfHostedArtifacts.settings.keywordLocalNetwork', 'local network']
    ])
  }
])
