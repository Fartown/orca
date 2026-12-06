import { createHash } from 'node:crypto'
import {
  projectSessionSnapshotContent,
  type ProjectCollabSession
} from '../../shared/cross-host-project-sessions/project-session-pull'

export function projectSessionSnapshotDigest(
  sessions: readonly ProjectCollabSession[],
  moreSessions: boolean,
  takesPtyMail?: true
): string {
  return createHash('sha256')
    .update(projectSessionSnapshotContent(sessions, moreSessions, takesPtyMail))
    .digest('base64url')
}
