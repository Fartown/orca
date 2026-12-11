import { join } from 'node:path'
import { directoryTranscriptImport } from '../native-chat/conversation-adoption/structured-agent-cli-conversations'
import { traeCliDataDir } from './trae-home-paths'
import { findTraeSessionFile } from './trae-session-file-lookup'

/** Chats and terminals share `$TRAECLI_HOME/sessions`; the account home is that CLI data folder. */
export const TRAE_TRANSCRIPT_IMPORT = directoryTranscriptImport({
  conversationStore: ({ accountHomePath }) => join(accountHomePath, 'sessions'),
  // The chat's own home, then the one Session History lists TRAE's conversations from.
  accountHomeCandidates: ({ selectedAccountHomePath }) => [
    ...new Set([selectedAccountHomePath, traeCliDataDir()])
  ],
  // Only this store: Codex's finder rescans Codex homes on a compressed-twin tie.
  findTranscript: ({ providerSessionId, store, strictErrors }) =>
    findTraeSessionFile(providerSessionId, {
      sessionsDir: store,
      strictErrors,
      includeCompressed: true
    })
})
