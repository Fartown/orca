import { formatAgentTypeLabel } from '../../../src/shared/agent-status/presentation/agent-type-label'
import type { MentionCandidate } from '../../../src/shared/workspace-session-mentions/contracts'
import type { ComposerMenuRow } from '../session/native-chat/composer/menus/MobileNativeChatComposerMenu'
import type { Translate } from '../i18n/mobile-i18n'
import { MENU_ROWS_PER_GROUP } from '../session/native-chat/composer/menus/mobile-native-chat-composer-menu'
import type { MobileMentions } from './use-mobile-mentions'

export type WorkspaceMentionRow = {
  kind: 'workspace-session'
  id: string
  name: string
  detail?: string
  loading?: boolean
  candidate?: MentionCandidate
}

export function workspaceMentionRows(
  mentions: MobileMentions | undefined,
  query: string,
  t: Translate
): WorkspaceMentionRow[] {
  if (!mentions?.enabled) {
    return []
  }
  const note = (name: string, loading = false): WorkspaceMentionRow[] => [
    { kind: 'workspace-session', id: 'workspace-session:status', name, loading }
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
    return note(t('workspaceMentions.loading', 'Loading sessions…'), true)
  }
  const term = query.trim().toLowerCase()
  const matches = mentions.candidates
    .filter((row) =>
      [row.title, row.agent, row.paneKey, row.sessionId].some((value) =>
        value.toLowerCase().includes(term)
      )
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
    id: `workspace-session:${candidate.recipientRef}`,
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
  return rows.length || term
    ? rows
    : note(t('workspaceMentions.empty', 'No other sessions in this workspace'))
}

export function confirmComposerSuggestion(
  rows: readonly ComposerMenuRow[],
  waitingForFiles: boolean,
  pick: (row: ComposerMenuRow) => void
): boolean {
  const first = rows.find((row) => row.kind !== 'workspace-session' || row.candidate)
  if (first) {
    if (!waitingForFiles || first.kind !== 'workspace-session') {
      pick(first)
    }
    return true
  }
  return waitingForFiles || rows.some((row) => row.kind === 'workspace-session' && row.loading)
}
