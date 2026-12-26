import { generatedSessionTitle } from '../../shared/ai-vault/contracts/ai-vault-session-title'
import type { AiVaultSession } from '../../shared/ai-vault/contracts/ai-vault-types'
import { buildAiVaultResumeCommand } from '../../shared/ai-vault/resume/ai-vault-resume-command'
import { parseCodexSessionFile } from '../ai-vault/scanners/codex/session-scanner-codex-parser'
import { createSnapshottableCodexResumeState } from '../ai-vault/scanners/codex/session-scanner-codex-resume-restore'
import type { FileWithMtime, ResumableSessionParseState } from '../ai-vault/session-scanner-types'
import type { TranscriptMessageSink } from '../ai-vault/transcripts/session-transcript-consumers'

/** TRAE writes Codex rollouts, so Codex's parser reads them; the row is relabelled as TRAE's own. */
export async function parseTraeSessionFile(
  file: FileWithMtime,
  platform: NodeJS.Platform,
  messages?: TranscriptMessageSink
): Promise<AiVaultSession | null> {
  const session = await parseCodexSessionFile(file, platform, null, undefined, messages)
  return session && relabelAsTrae(session, platform)
}

/** Codex's append-only fold, so a growing TRAE rollout rescans only its new lines. */
export function createTraeSessionResumeState(
  file: FileWithMtime,
  messages: TranscriptMessageSink
): ResumableSessionParseState {
  return traeResumeState(createSnapshottableCodexResumeState(file, null, messages))
}

// No snapshot: persisted resume points restore through Codex's restorer and would come back as Codex rows.
function traeResumeState(codex: ResumableSessionParseState): ResumableSessionParseState {
  const { snapshot: _codexOnly, ...fold } = codex
  return {
    ...fold,
    clone: () => traeResumeState(codex.clone()),
    finalize: async (platform, options) => {
      const session = await codex.finalize(platform, options)
      return session && relabelAsTrae(session, platform)
    }
  }
}

function relabelAsTrae(session: AiVaultSession, platform: NodeJS.Platform): AiVaultSession {
  const { executionHostId, sessionId, filePath, cwd } = session
  return {
    ...session,
    id: `${executionHostId}:trae:${sessionId}:${filePath}`,
    agent: 'trae',
    title:
      session.title === generatedSessionTitle('codex', sessionId)
        ? generatedSessionTitle('trae', sessionId)
        : session.title,
    codexHome: null,
    resumeCommand: buildAiVaultResumeCommand({
      agent: 'trae',
      sessionId,
      resumeFilePath: filePath,
      cwd,
      platform
    })
  }
}
