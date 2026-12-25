import { useTranslate } from '@/i18n/use-translate'
import type { HtmlPlacement } from '../html-comments/html-comment-surface'

export function usePositionLabel(state?: HtmlPlacement['state']): string | null {
  const t = useTranslate()
  switch (state) {
    case 'changed':
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlChanged', 'Original changed')
    case 'deleted':
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlDeleted', 'Original deleted')
    case 'hidden':
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlHidden', 'Currently hidden')
    case 'ambiguous':
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlAmbiguous', 'Uncertain match')
    case 'missing':
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlMissing', 'Position not found')
    case 'exact':
      return null
    case undefined:
      return t('auto.components.selfHostedArtifacts.shareViewer.htmlChecking', 'Checking position…')
  }
}
