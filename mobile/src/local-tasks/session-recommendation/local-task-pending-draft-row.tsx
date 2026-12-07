import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { formatAgentTypeLabel } from '../../../../src/shared/agent-status/presentation/agent-type-label'
import type { LocalTaskRecommendation } from '../../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { createMobileAiVaultResumeMutationRegistry } from '../../agent-history/ai-vault-resume-launch'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { spacing, typography } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { localTaskCardStylesSheet } from '../local-task-card'
import type { LocalTaskSite } from '../local-task-endpoint'
import { localTaskSessionHref } from '../local-task-work-navigation'
import { formatLocalTaskAgo, localTasksCopy } from '../local-tasks-copy'
import type { LocalTasksLibrary } from '../use-local-tasks-library'
import {
  continueMobileLocalTaskDraft,
  mobileLocalTaskDraftContinueBlock
} from './local-task-pending-draft-continue'
import { localTaskPendingDraftsCopy } from './local-task-pending-drafts-copy'
import { RecommendationAction } from './local-task-recommendation-controls'
import { localTaskRecommendationCopy } from './local-task-recommendation-copy'
import { localTaskRecommendationNewTask } from './local-task-recommendation-draft'
import {
  localTaskRecommendationPlace,
  localTaskRefAndStatus
} from './local-task-recommendation-view'
import { useMobileRecommendationActions } from './use-mobile-recommendation-actions'

export type LocalTaskPendingDraftSite = Pick<
  LocalTaskSite,
  'hostId' | 'endpoint' | 'client' | 'connState' | 'label' | 'resolveExecutionOrigin'
>

function resumeMutationId(draftId: string): string {
  const random = Math.random().toString(36).slice(2, 10)
  return `local-task-draft-resume:${draftId}:${Date.now().toString(36)}:${random}`
}

/** One draft in the list: what the session was about, where it stands, and what to do with it. */
export function LocalTaskPendingDraftRow(props: {
  row: LocalTaskRecommendation
  site: LocalTaskPendingDraftSite
  library: LocalTasksLibrary
  now: number
  /** The library is in contact and writable; without it the draft is shown, not answered. */
  canWrite: boolean
  first: boolean
  onNavigate: (href: string) => void
  onReview: () => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const localTaskCardStyles = useThemedStyles(localTaskCardStylesSheet)
  const copy = localTaskPendingDraftsCopy(t)
  const taskCopy = localTasksCopy(t)
  const recommendCopy = localTaskRecommendationCopy(t)
  const { row, site, library } = props
  const actions = useMobileRecommendationActions({
    client: site.client,
    tasks: library.tasks,
    onSettled: () => library.reload(['recommendations'])
  })
  // Why kept per draft: a resume retried after a lost reply must not open a second terminal.
  const [mutations] = useState(() => createMobileAiVaultResumeMutationRegistry(resumeMutationId))
  const [continuing, setContinuing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const { draft } = row
  if (!draft) {
    return null
  }
  const connected = site.connState === 'connected'
  const closedAt = row.closedAt ?? null
  const existing =
    draft.kind === 'existing' ? library.tasks.find((task) => task.id === draft.taskId) : undefined
  const place =
    draft.kind === 'new'
      ? localTaskRecommendationPlace(draft, library.tasks, library.projects, recommendCopy)
      : existing
        ? `${recommendCopy.suggestExisting} ${localTaskRefAndStatus(existing, library.projects)}`
        : draft.kind === 'choose'
          ? recommendCopy.suggestChoose
          : null
  const state = !connected
    ? copy.unverifiable(site.label)
    : closedAt === null
      ? copy.running
      : copy.closedAt(formatLocalTaskAgo(taskCopy, closedAt, props.now))
  const continueBlock =
    closedAt === null ? null : mobileLocalTaskDraftContinueBlock(row, site, copy)
  const busy = actions.busy || continuing
  const openSession = () => {
    const href = localTaskSessionHref({
      hostId: site.hostId,
      endpoint: site.endpoint,
      resolveExecutionOrigin: site.resolveExecutionOrigin,
      workspace: null,
      session: {
        id: row.id,
        taskId: '',
        hostId: row.session.hostId,
        worktreeId: row.session.worktreeId,
        instanceId: null,
        surface: row.session.surface,
        tabId: null,
        paneKey: row.session.paneKey ?? null,
        sessionId: row.session.sessionId ?? null,
        providerSession: row.providerSessionId ?? null,
        agent: row.agent ?? null,
        linkedVia: 'manual',
        openedAt: row.createdAt ?? row.updatedAt
      }
    })
    if (href) {
      props.onNavigate(href)
    } else {
      setNotice(taskCopy.work.cannotOpenHere)
    }
  }
  const continueSession = async () => {
    if (!site.client) {
      return
    }
    setContinuing(true)
    setNotice(null)
    const result = await continueMobileLocalTaskDraft({
      client: site.client,
      site,
      row,
      clientMutationId: mutations.claim(row.id),
      copy
    })
    setContinuing(false)
    if ('href' in result) {
      mutations.releaseOnSuccess(row.id)
      props.onNavigate(result.href)
    } else {
      setNotice(result.message)
    }
  }
  const summary = row.summary?.text ?? row.progress?.text
  // Why the branch last: it is the part that may be cut off.
  const meta = [place, row.agent ? formatAgentTypeLabel(row.agent) : null, row.branch]
  return (
    <View
      style={[styles.row, props.first && styles.rowFirst]}
      testID={`local-task-pending-draft-${row.id}`}
    >
      <Text style={styles.title} numberOfLines={2}>
        {localTaskRecommendationNewTask(draft).task.title}
      </Text>
      <Text style={styles.meta} numberOfLines={2}>
        {meta.filter(Boolean).join(' · ')}
      </Text>
      <Text style={connected ? styles.meta : styles.stale}>
        {continueBlock && connected ? `${state} · ${continueBlock}` : state}
      </Text>
      {summary ? (
        <Text style={row.summary ? styles.summary : styles.progress} numberOfLines={3}>
          {summary}
        </Text>
      ) : null}
      {(notice ?? actions.error) ? (
        <Text style={styles.error}>{notice ?? actions.error}</Text>
      ) : null}
      <View style={localTaskCardStyles.actions}>
        <RecommendationAction
          label={recommendCopy.decline}
          disabled={!props.canWrite || busy}
          onPress={() => void actions.dismiss(row)}
        />
        {closedAt === null ? (
          <RecommendationAction label={copy.openSession} onPress={openSession} />
        ) : continueBlock ? null : (
          <RecommendationAction
            label={copy.continue}
            disabled={!connected || busy}
            onPress={() => void continueSession()}
          />
        )}
        <RecommendationAction primary label={copy.review} onPress={props.onReview} />
      </View>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  row: {
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle
  },
  rowFirst: { borderTopWidth: 0 },
  title: { color: colors.textPrimary, fontSize: typography.bodySize, fontWeight: '600' },
  meta: { color: colors.textMuted, fontSize: typography.metaSize, lineHeight: 18 },
  stale: { color: colors.statusAmberText, fontSize: typography.metaSize, lineHeight: 18 },
  summary: { color: colors.textPrimary, fontSize: typography.metaSize + 1, lineHeight: 19 },
  progress: { color: colors.textSecondary, fontSize: typography.metaSize + 1, lineHeight: 19 },
  error: { color: colors.statusRed, fontSize: typography.metaSize, lineHeight: 18 }
}))
