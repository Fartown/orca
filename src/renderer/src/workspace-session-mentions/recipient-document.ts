import {
  sessionReferenceLabel,
  sessionReferenceToken
} from '../../../shared/workspace-session-mentions/session-reference-token'

export const RECIPIENT_NODE = 'workspaceSessionRecipient'

/** A picked session named to the current agent; the token is everything the agent receives. */
export type WorkspaceRecipient = {
  kind: 'workspaceSession'
  label: string
  token: string
}

export function newWorkspaceRecipient(title: string, sessionId: string): WorkspaceRecipient | null {
  const token = sessionReferenceToken(title, sessionId)
  return token === null
    ? null
    : { kind: 'workspaceSession', label: sessionReferenceLabel(title), token }
}
