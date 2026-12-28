import { useTranslate } from '@/i18n/use-translate'

/** What a button that opens and closes a side does next. */
export function useSideAction({
  label,
  detail,
  isOpen
}: {
  label: string
  detail?: string
  isOpen: boolean
}): string {
  const t = useTranslate()
  return isOpen
    ? t('markdownReader.closePanel', 'Close {{name}}', { name: label })
    : detail
      ? t('markdownReader.openPanelWith', 'Open {{name}}, {{detail}}', { name: label, detail })
      : t('markdownReader.openPanel', 'Open {{name}}', { name: label })
}
