import type { AiVaultSession } from '../../shared/ai-vault/contracts/ai-vault-types'
import { buildAiVaultResumeCommand } from '../../shared/ai-vault/resume/ai-vault-resume-command'
import { generatedSessionTitle } from '../ai-vault/parsing/session-scanner-accumulator'
import { parseCodexSessionFile } from '../ai-vault/scanners/codex/session-scanner-codex-parser'
import type { FileWithMtime } from '../ai-vault/session-scanner-types'
import type { TranscriptMessageSink } from '../ai-vault/transcripts/session-transcript-consumers'

/** TRAE writes Codex rollouts, so Codex's parser reads them; the row is relabelled as TRAE's own. */
export async function parseTraeSessionFile(
  file: FileWithMtime,
  platform: NodeJS.Platform,
  messages?: TranscriptMessageSink
): Promise<AiVaultSession | null> {
  const session = await parseCodexSessionFile(file, platform, null, undefined, messages)
  if (!session) {
    return null
  }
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
