import { toast } from 'sonner'
import type { Translate } from '@/i18n/use-translate'

export async function copyShareText(text: string, copied: string, t: Translate): Promise<void> {
  try {
    await window.api.ui.writeClipboardText(text)
    toast.success(copied)
  } catch {
    toast.error(
      t(
        'markdownReader.page.copyFailed',
        'The browser did not allow copying. Select the text instead.'
      )
    )
  }
}
