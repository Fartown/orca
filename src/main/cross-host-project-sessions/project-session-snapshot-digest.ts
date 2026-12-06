import { createHash } from 'node:crypto'
import {
  projectSessionSnapshotContent,
  type ProjectCollabSession
} from '../../shared/cross-host-project-sessions/project-session-pull'

export function projectSessionSnapshotDigest(
  sessions: readonly ProjectCollabSession[],
  moreSessions: boolean
): string {
  return createHash('sha256')
    .update(projectSessionSnapshotContent(sessions, moreSessions))
    .digest('base64url')
}
