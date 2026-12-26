import { useEffect, useEffectEvent, useRef } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'

/** Says that the document became another one while it was read, once it is known what changed in it. */
export function useUpdateNotice({
  markdown,
  changes,
  onShow
}: {
  markdown: string
  changes: number
  onShow: () => void
}): void {
  const t = useTranslate()
  const shown = useRef(markdown)
  const say = useEffectEvent((): void => {
    toast(
      t('markdownReader.page.updated', 'The document was updated: {{count}} changes', {
        count: changes,
        defaultValue_one: 'The document was updated: {{count}} change'
      }),
      { action: { label: t('markdownReader.page.view', 'Show'), onClick: onShow } }
    )
  })
  useEffect(() => {
    if (shown.current !== markdown && changes > 0) {
      shown.current = markdown
      say()
    }
  }, [markdown, changes])
}
