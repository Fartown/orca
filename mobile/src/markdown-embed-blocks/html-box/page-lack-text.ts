import type { Translate } from '../../i18n/mobile-i18n'
import type { PageLack } from './phone-page-run'

/** What to tell the reader about something a page wanted; `text` is what the page said itself. */
export function pageLackText(t: Translate, lack: PageLack, text: string): string {
  switch (lack) {
    case 'said':
      return text
    case 'confirm':
      return t('markdownEmbedBlocks.askAgain', '{{question}} Do it again to confirm.', {
        question: text
      })
    case 'silence':
      return t('markdownEmbedBlocks.noAnswer', 'No answer from the site')
    case 'sound':
      return t('markdownEmbedBlocks.fileMissing', 'Couldn’t get this file. It may be too large.')
    case 'codec':
      return t(
        'files.fileMediaPreview.unsupportedCodec',
        'Unable to play this media file. Its codec may not be supported on this device.'
      )
    case 'prompt':
    case 'other':
      return t(
        'markdownEmbedBlocks.onComputer',
        'This doesn’t work on the phone. Use your computer.'
      )
  }
}
