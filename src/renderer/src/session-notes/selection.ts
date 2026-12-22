import { toast } from 'sonner'
import { readNativeChatTranscriptSelection } from '@/components/native-chat/selection-quotes/native-chat-transcript-selection'
import type { QuotableSelection } from '@/components/native-chat/selection-quotes/SelectionAddToChatPopover'
import { translate } from '@/i18n/i18n'
import { SESSION_NOTE_MAX_LENGTH } from '../../../shared/session-notes/contract'
import { resolveNoteSession, runNotes, selectionLocation, type NoteSource } from './session'

export function withNoteSelection(
  root: HTMLElement,
  source: NoteSource,
  quote: QuotableSelection | null
): QuotableSelection | null {
  const text = quote?.text ?? readNativeChatTranscriptSelection(root).trim()
  if (!text) {
    return null
  }
  const range = quote?.range ?? window.getSelection()?.getRangeAt(0)
  const location = selectionLocation(source)
  if (!location || !range) {
    return quote
  }

  async function save() {
    if (text.length > SESSION_NOTE_MAX_LENGTH) {
      toast.error(
        translate('sessionNotes.tooLong', 'Notes can contain up to {{limit}} characters.', {
          limit: SESSION_NOTE_MAX_LENGTH
        })
      )
      return
    }
    try {
      const session = location && (await resolveNoteSession(location))
      if (!session) {
        toast.error(translate('sessionNotes.unavailable', 'Open an agent session to use notes.'))
        return
      }
      await runNotes(session, { op: 'add', sessionId: session.sessionId, text })
      toast.success(translate('sessionNotes.added', 'Added to notes'))
    } catch {
      toast.error(translate('sessionNotes.saveFailed', 'Could not save note.'))
    }
  }
  return { text, range, noteSource: { only: !quote, save: () => void save() } }
}
