import {
  cloneSessionAccumulator,
  createAccumulator,
  sessionIdFromFileName
} from '../ai-vault/parsing/session-scanner-accumulator'
import { claudeTranscriptBucketName } from '../ai-vault/scanners/claude/claude-project-dir-encoding'
import type { ClaudeUsageTokens } from '../ai-vault/scanners/claude/claude-response-usage'
import type { FileWithMtime, SessionAccumulator } from '../ai-vault/session-scanner-types'
import type { TranscriptMessageSink } from '../ai-vault/transcripts/session-transcript-consumers'

export type ClaudeSessionParseState = {
  accumulator: SessionAccumulator
  metaTitle: string | null
  generatedTitle: string | null
  firstUserTitle: string | null
  afterLocalCommandCaveat: boolean
  pendingBucket: string | null
  /** Kept apart from metaTitle so native name evidence can cite its source record. */
  agentName: string | null
  // Usage already counted per recent response; one response spans several lines.
  responseUsage: Map<string, ClaudeUsageTokens>
}

export function createClaudeSessionParseState(
  file: FileWithMtime,
  messages?: TranscriptMessageSink
): ClaudeSessionParseState {
  return {
    accumulator: createAccumulator({
      agent: 'claude',
      file,
      sessionId: sessionIdFromFileName(file.path),
      messages
    }),
    metaTitle: null,
    generatedTitle: null,
    firstUserTitle: null,
    afterLocalCommandCaveat: false,
    pendingBucket: claudeTranscriptBucketName(file.path),
    agentName: null,
    responseUsage: new Map()
  }
}

export function cloneClaudeSessionParseState(
  state: ClaudeSessionParseState
): ClaudeSessionParseState {
  return {
    ...state,
    accumulator: cloneSessionAccumulator(state.accumulator),
    responseUsage: new Map(state.responseUsage)
  }
}
