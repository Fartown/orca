import { formatAgentTypeLabel } from '../../../src/shared/agent-status/presentation/agent-type-label'
import type { SessionCandidate } from '../../../src/shared/workspace-session-mentions/session-candidates'
import type { ComposerMenuRow } from '../session/native-chat/composer/menus/MobileNativeChatComposerMenu'
import type { Translate } from '../i18n/mobile-i18n'
import { MENU_ROWS_PER_GROUP } from '../session/native-chat/composer/menus/mobile-native-chat-composer-menu'
import type { MobileMentions } from './use-mobile-mentions'

export type WorkspaceMentionRow = {
  kind: 'workspace-session'
  id: string
  name: string
  detail?: string
  candidate?: SessionCandidate
}

export function workspaceMentionRows(
  mentions: MobileMentions | undefined,
  query: string,
  t: Translate
): WorkspaceMentionRow[] {
  if (!mentions?.enabled) {
    return []
  }
  const note = (name: string): WorkspaceMentionRow[] => [
    { kind: 'workspace-session', id: 'workspace-session:status', name }
  ]
  if (!mentions.host?.connected) {
    return note(t('workspaceMentions.offline', 'Host offline'))
  }
  if (!mentions.host.supported) {
    return note(t('workspaceMentions.update', 'Update Orca on this host to mention a session.'))
  }
  if (mentions.failed) {
    return note(t('workspaceMentions.listFailed', 'Could not load workspace sessions.'))
  }
  if (!mentions.candidates) {
    return note(t('workspaceMentions.loading', 'Loading sessions…'))
  }
  const term = query.toLowerCase()
  const titleOnly = /\s/.test(query)
  const matches = mentions.candidates
    .filter(
      (row) =>
        row.title.toLowerCase().includes(term) ||
        (!titleOnly &&
          [row.agent, row.paneKey, row.sessionId].some((value) =>
            value.toLowerCase().includes(term)
          ))
    )
    .sort(
      (a, b) =>
        Number(b.title.toLowerCase().includes(term)) -
          Number(a.title.toLowerCase().includes(term)) || b.updatedAt - a.updatedAt
    )
  const names = new Set<string>()
  const repeated = new Set<string>()
  for (const row of mentions.candidates) {
    if (names.has(row.title)) {
      repeated.add(row.title)
    }
    names.add(row.title)
  }
  const rows = matches.slice(0, MENU_ROWS_PER_GROUP).map((candidate) => ({
    kind: 'workspace-session' as const,
    id: `workspace-session:${candidate.sessionId}`,
    name: candidate.title,
    candidate,
    detail: [
      formatAgentTypeLabel(candidate.agent),
      t(`worktree.agentRowDisplay.${candidate.state}`, candidate.state),
      repeated.has(candidate.title) && (candidate.sessionId || candidate.paneKey)
    ]
      .filter(Boolean)
      .join(' · ')
  }))
  if (rows.length) {
    return rows
  }
  return term
    ? note(t('agentHistory.panel.noSearchResults', 'No sessions match your search.'))
    : note(t('workspaceMentions.empty', 'No other sessions in this workspace'))
}

export function confirmComposerSuggestion(
  rows: readonly ComposerMenuRow[],
  waitingForFiles: boolean,
  pick: (row: ComposerMenuRow) => void
): boolean {
  const first = rows[0]
  if (!first) {
    return waitingForFiles
  }
  if (first.kind !== 'workspace-session' || first.candidate) {
    pick(first)
  }
  return true
}
