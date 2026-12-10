import {
  createAccumulator,
  sessionIdFromFileName
} from '../ai-vault/parsing/session-scanner-accumulator'
import type { ClaudeUsageTokens } from '../ai-vault/scanners/claude/claude-response-usage'
import type { FileWithMtime, SessionAccumulator } from '../ai-vault/session-scanner-types'
import type { TranscriptMessageSink } from '../ai-vault/transcripts/session-transcript-consumers'

export type ClaudeSessionParseState = {
  accumulator: SessionAccumulator
  metaTitle: string | null
  generatedTitle: string | null
  firstUserTitle: string | null
  afterLocalCommandCaveat: boolean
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
    agentName: null,
    responseUsage: new Map()
  }
}

export function cloneClaudeSessionParseState(
  state: ClaudeSessionParseState
): ClaudeSessionParseState {
  return {
    accumulator: {
      ...state.accumulator,
      previewMessages: [...state.accumulator.previewMessages]
    },
    metaTitle: state.metaTitle,
    generatedTitle: state.generatedTitle,
    firstUserTitle: state.firstUserTitle,
    afterLocalCommandCaveat: state.afterLocalCommandCaveat,
    agentName: state.agentName,
    responseUsage: new Map(state.responseUsage)
  }
}
