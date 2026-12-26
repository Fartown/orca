import type { Translate } from '@/i18n/use-translate'
import type { SendNotesNoun } from '../../editor/review-note-delivery/SendNotesButton'

export type { SendNotesNoun }

export function sendMenuTitle(
  t: Translate,
  mode: 'send' | 'add-to-chat',
  noun?: SendNotesNoun
): string {
  if (mode === 'add-to-chat') {
    return t('components.native-chat.addSelectionToChat', 'Add to chat')
  }
  return noun === 'comments'
    ? t('markdownReader.notes.sendTo', 'Send comments to')
    : t('auto.components.editor.ReviewNotesSendMenuContent.03378aea75', 'Send notes to')
}
