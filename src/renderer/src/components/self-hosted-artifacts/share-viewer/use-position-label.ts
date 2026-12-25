import { useTranslate } from '@/i18n/use-translate'
import type { HtmlPlacement } from '../html-comments/html-comment-surface'

export function usePositionLabels(): Record<Exclude<HtmlPlacement['state'], 'exact'>, string> {
  const t = useTranslate()
  return {
    changed: t('auto.components.selfHostedArtifacts.shareViewer.htmlChanged', 'Original changed'),
    deleted: t('auto.components.selfHostedArtifacts.shareViewer.htmlDeleted', 'Original deleted'),
    hidden: t('auto.components.selfHostedArtifacts.shareViewer.htmlHidden', 'Currently hidden'),
    ambiguous: t(
      'auto.components.selfHostedArtifacts.shareViewer.htmlAmbiguous',
      'Uncertain match'
    ),
    missing: t('auto.components.selfHostedArtifacts.shareViewer.htmlMissing', 'Position not found')
  }
}

export function usePositionLabel(state?: HtmlPlacement['state']): string | null {
  const t = useTranslate()
  const labels = usePositionLabels()
  if (state === undefined) {
    return t('auto.components.selfHostedArtifacts.shareViewer.htmlChecking', 'Checking position…')
  }
  return state === 'exact' ? null : labels[state]
}
