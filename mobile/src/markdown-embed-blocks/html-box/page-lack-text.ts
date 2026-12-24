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
    case 'post':
      return t(
        'markdownEmbedBlocks.noSending',
        'Pages can’t send data from the phone. Use your computer.'
      )
    case 'media':
      return t('markdownEmbedBlocks.noMedia', 'Audio and video don’t play on the phone')
    default:
      return t(
        'markdownEmbedBlocks.onComputer',
        'This doesn’t work on the phone. Use your computer.'
      )
  }
}
