import { toast } from 'sonner'
import type { Translate } from '@/i18n/use-translate'

export async function copyShareText(text: string, t: Translate): Promise<void> {
  try {
    await window.api.ui.writeClipboardText(text)
    toast.success(t('markdownReader.page.copied', 'Copied'))
  } catch {
    toast.error(t('markdownReader.page.copyFailed', 'The browser did not allow copying'))
  }
}
