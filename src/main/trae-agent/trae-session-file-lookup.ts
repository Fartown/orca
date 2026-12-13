import { isWslUncPath } from '../../shared/file-access/wsl-paths'
import {
  findHostSessionFile,
  type HostSessionLookupOptions
} from '../native-chat/transcript-discovery/session-file-host-lookup'
import { findWslSessionPath } from '../native-chat/transcript-discovery/wsl-session-path-scan'
import { traeSessionsDir } from './trae-home-paths'

export type TraeSessionFileLookupOptions = Pick<
  HostSessionLookupOptions,
  'signal' | 'strictErrors' | 'assertCurrent' | 'includeCompressed'
> & {
  /** Defaults to this host's `$TRAECLI_HOME/sessions`. */
  sessionsDir?: string
}

/** TRAE writes Codex-shaped rollouts under its own home only, so Codex homes are never searched. */
export async function findTraeSessionFile(
  sessionId: string,
  options: TraeSessionFileLookupOptions = {}
): Promise<string | null> {
  const trimmedId = sessionId.trim()
  if (!trimmedId) {
    return null
  }
  const root = options.sessionsDir ?? traeSessionsDir()
  return isWslUncPath(root)
    ? findWslSessionPath('codex', root, trimmedId, options.signal, options.includeCompressed)
    : findHostSessionFile('codex', root, trimmedId, options)
}
