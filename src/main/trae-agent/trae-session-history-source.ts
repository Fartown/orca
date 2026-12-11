import { basename } from 'node:path'
import type { AiVaultAgentSource } from '../ai-vault/discovery/session-scanner-agent-sources'
import { sessionRootDirs } from '../ai-vault/discovery/session-scanner-roots'
import { traeSessionsDir } from './trae-home-paths'

/** The host scans its own `$TRAECLI_HOME/sessions`; WSL guests keep TRAE's default home. */
export const TRAE_AGENT_SOURCE: AiVaultAgentSource = {
  rootDirs: (options, wslHomeDirs) =>
    sessionRootDirs(options.traeSessionsDir ?? traeSessionsDir(), wslHomeDirs, [
      '.trae',
      'cli',
      'sessions'
    ]),
  // Codex rollouts, which Codex may also archive as `.jsonl.zst`.
  extensions: ['.jsonl', '.zst'],
  filePredicate: (filePath) =>
    !filePath.toLowerCase().endsWith('.zst') || /^rollout-.+\.jsonl\.zst$/.test(basename(filePath))
}
