// Lets `orca agent read` serve an Antigravity terminal session, so the bot a stop notice wakes can
// read the whole conversation. The read runs on the host that owns the session; it opens only that
// conversation's own transcript, never an arbitrary path a hook reported.
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { parseJsonObject } from '../ai-vault/parsing/session-json-object'
import {
  ANTIGRAVITY_FULL_TRANSCRIPT_FILE,
  ANTIGRAVITY_TRANSCRIPT_FILE,
  antigravityConversationIdFromTranscriptPath
} from '../ai-vault/scanners/antigravity/session-scanner-antigravity-paths'
import { decodeAntigravityTranscriptRecord } from '../native-chat/transcript-decoding/transcript-line-decoders-antigravity'
import { isTranscriptFile } from '../native-chat/transcript-discovery/transcript-file-presence'
import type { NativeChatLineDecoder } from '../native-chat/transcript-tail-reader'
import type { AgentType } from '../../shared/agent-status/contracts/agent-status-types'

const CONVERSATION_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/
const TRANSCRIPT_NAMES = [ANTIGRAVITY_FULL_TRANSCRIPT_FILE, ANTIGRAVITY_TRANSCRIPT_FILE]

// Module-level: the first-read cache keys on the decoder's identity.
const decodeAntigravitySessionLine: NativeChatLineDecoder = (line) => {
  const record = parseJsonObject(line)
  return record ? (decodeAntigravityTranscriptRecord(record)?.message ?? null) : null
}

/** The conversation's log folders to try: the one its hook named, then agy's default store. */
export function antigravitySessionLogDirs(
  sessionId: string,
  transcriptPath: string | undefined,
  home: string = homedir()
): string[] {
  if (!CONVERSATION_ID.test(sessionId)) {
    return []
  }
  const dirs: string[] = []
  if (
    transcriptPath &&
    TRANSCRIPT_NAMES.includes(basename(transcriptPath)) &&
    antigravityConversationIdFromTranscriptPath(transcriptPath) === sessionId
  ) {
    dirs.push(dirname(transcriptPath))
  }
  dirs.push(
    join(home, '.gemini', 'antigravity-cli', 'brain', sessionId, '.system_generated', 'logs')
  )
  return [...new Set(dirs)]
}

async function resolveAntigravitySessionTranscript(
  sessionId: string,
  transcriptPath: string | undefined
): Promise<string | null> {
  for (const dir of antigravitySessionLogDirs(sessionId, transcriptPath)) {
    // agy may compact transcript.jsonl; the full transcript keeps every step.
    for (const name of TRANSCRIPT_NAMES) {
      const candidate = join(dir, name)
      if (await isTranscriptFile(candidate)) {
        return candidate
      }
    }
  }
  return null
}

export type AntigravitySessionRead = {
  decode: NativeChatLineDecoder
  resolvePath: (sessionId: string, transcriptPath: string | undefined) => Promise<string | null>
}

const ANTIGRAVITY_SESSION_READ: AntigravitySessionRead = {
  decode: decodeAntigravitySessionLine,
  resolvePath: resolveAntigravitySessionTranscript
}

/** How to read this agent's transcript when it is an Antigravity terminal session; null otherwise. */
export function antigravitySessionRead(agent: AgentType): AntigravitySessionRead | null {
  return agent === 'antigravity' ? ANTIGRAVITY_SESSION_READ : null
}
