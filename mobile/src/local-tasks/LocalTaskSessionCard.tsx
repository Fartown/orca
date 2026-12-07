import { useContext } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { ChevronRight, ClipboardList } from 'lucide-react-native'
import type { LocalTaskRecommendation } from '../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { AgentStateDot } from '../agents/presentation/AgentStateDot'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useRouteHandoff } from '../navigation/route-handoff'
import type { MobileSessionTab } from '../session/tabs/mobile-session-tabs'
import { spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { WorkspaceServerContext } from '../worktree/execution-hosts/workspace-server-context'
import { localTasksCopy } from './local-tasks-copy'
import { localTasksRouteHref } from './local-tasks-route'
import type { SessionLinkRequest } from './local-task-session-link-sheet'
import {
  LocalTaskRecommendationAnalyzing,
  LocalTaskRecommendationSection,
  LocalTaskRecommendationSuggestion
} from './session-recommendation/local-task-recommendation-card'
import { hasLocalTaskRecommendationSuggestion } from './session-recommendation/local-task-recommendation-view'
import { useMobileSessionRecommendation } from './session-recommendation/use-mobile-session-recommendation'
import { safePaneKey } from './use-local-task-session-strip'

type CardController = {
  hostId: string | undefined
  worktreeId: string
  activeSessionTab: MobileSessionTab | null | undefined
}

/** Opens the task form on a pending recommendation, from the card's "Edit". */
export type RecommendationEditRequest = {
  hostId: string
  worktreeId: string
  recommendation: LocalTaskRecommendation
}

/**
 * The ids a session link records for the open tab, as the route's host names them (which is the
 * library's own form, D-008); null when the tab is not an agent.
 */
function sessionIdsFor(tab: MobileSessionTab | null | undefined) {
  if (tab?.type === 'agent-session') {
    return { surface: 'chat' as const, sessionId: tab.sessionId, tabId: tab.id }
  }
  if (tab?.type !== 'terminal' || (!tab.launchAgent && !tab.agentStatus)) {
    return null
  }
  const tabId = tab.parentTabId ?? tab.id
  const paneKey = tab.leafId ? safePaneKey(tabId, tab.leafId) : null
  return { surface: 'terminal' as const, tabId, ...(paneKey ? { paneKey } : {}) }
}

/**
 * The tab detail card names the task of the tab that opened it; an unlinked session shows what its
 * library's host recommends instead (m2–m6), and a linked one any new suggestion for its task.
 */
export function LocalTaskSessionCard({
  controller,
  onOpenTask,
  onLinkSession,
  onEditRecommendation
}: {
  controller: CardController
  onOpenTask?: () => void
  onLinkSession?: (request: SessionLinkRequest) => void
  onEditRecommendation?: (request: RecommendationEditRequest) => void
}) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const copy = localTasksCopy(t)
  const router = useRouteHandoff()
  const serverName = useContext(WorkspaceServerContext)?.name ?? null
  const { strip, endpoint, activeTab, recommendation } = useMobileSessionRecommendation(controller)
  const hostId = controller.hostId
  const unlinked = !strip.openSession
  const pending =
    unlinked && recommendation?.state === 'pending' && recommendation.draft ? recommendation : null
  const analyzing = unlinked && recommendation?.state === 'analyzing'
  const suggestion =
    !unlinked &&
    recommendation?.state === 'linked' &&
    hasLocalTaskRecommendationSuggestion(recommendation.suggestion)
      ? recommendation
      : null
  const line = pending ? null : strip.line
  if (!hostId || (!line && !pending && !analyzing)) {
    return null
  }
  const library = {
    client: strip.client,
    data: strip.data,
    live: strip.live,
    reload: strip.reload
  }
  const linkable =
    line && strip.live && line.workspace && unlinked ? sessionIdsFor(activeTab) : null
  const openState = strip.openSession
    ? strip.liveProgress?.sessions.find((entry) => entry.taskSessionId === strip.openSession?.id)
        ?.state
    : undefined
  const attentionState = openState === 'waiting' || openState === 'blocked' ? openState : null
  const status = strip.live
    ? attentionState
      ? copy.work.sessionStates[attentionState]
      : null
    : copy.work.sessionStates.unverifiable
  const openTask = (taskId: string) => {
    onOpenTask?.()
    router.push(localTasksRouteHref(hostId, { taskId }, { executionHost: endpoint.executionHost }))
  }
  const pickAnother = (shown: LocalTaskRecommendation) => {
    const ids = sessionIdsFor(activeTab)
    if (!ids || !onLinkSession) {
      return
    }
    onLinkSession({
      hostId,
      worktreeId: controller.worktreeId,
      activeSessionTab: activeTab,
      workspaceTaskId: null,
      record: { hostId: shown.session.hostId, worktreeId: shown.session.worktreeId, ...ids },
      recommendation: { id: shown.id }
    })
  }

  return (
    <View style={styles.cardSection} testID="local-task-session-card">
      {pending ? (
        <LocalTaskRecommendationSection
          recommendation={pending}
          library={library}
          pairedHostId={hostId}
          serverName={endpoint.executionHost ? (serverName ?? '') : null}
          onEdit={() => {
            onOpenTask?.()
            onEditRecommendation?.({
              hostId,
              worktreeId: controller.worktreeId,
              recommendation: pending
            })
          }}
          onPickAnother={() => pickAnother(pending)}
        />
      ) : null}
      {line ? (
        <Pressable
          style={styles.taskTarget}
          accessibilityRole="button"
          accessibilityLabel={`${line.task.title}, ${line.task.ref}`}
          accessibilityHint={t('localTasks.work.openTask', 'Open task')}
          onPress={() => openTask(line.task.id)}
        >
          <ClipboardList size={16} color={colors.textSecondary} />
          <View style={styles.taskIdentity}>
            <Text style={styles.taskText} numberOfLines={2}>
              {line.task.title}
            </Text>
            <Text style={styles.refText}>{line.task.ref}</Text>
          </View>
          <ChevronRight size={16} color={colors.textMuted} />
        </Pressable>
      ) : null}
      {line && status ? (
        <View style={styles.state} testID="local-task-card-state">
          {strip.live && attentionState ? <AgentStateDot state={attentionState} /> : null}
          <Text style={styles.stateText} numberOfLines={1}>
            {status}
          </Text>
        </View>
      ) : null}
      {suggestion ? (
        <LocalTaskRecommendationSuggestion recommendation={suggestion} library={library} />
      ) : null}
      {analyzing ? <LocalTaskRecommendationAnalyzing /> : null}
      {line && linkable && line.workspace && strip.client && onLinkSession ? (
        <Pressable
          style={styles.target}
          accessibilityRole="button"
          onPress={() =>
            line.workspace &&
            onLinkSession({
              hostId,
              worktreeId: controller.worktreeId,
              activeSessionTab: activeTab,
              workspaceTaskId: line.workspace.taskId,
              record: {
                hostId: line.workspace.hostId,
                ...(line.workspace.worktreeId ? { worktreeId: line.workspace.worktreeId } : {}),
                ...linkable
              }
            })
          }
        >
          <Text style={styles.action}>{copy.work.linkSessionToTask}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  // The menu draws its footer bare: the card pads itself and rules itself off like a menu row.
  cardSection: {
    width: '100%',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator
  },
  taskTarget: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  taskIdentity: { flex: 1, gap: spacing.xs },
  taskText: {
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '600'
  },
  refText: { color: colors.textMuted, fontSize: typography.metaSize },
  target: { alignSelf: 'flex-start', paddingVertical: spacing.xs },
  state: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  stateText: { color: colors.textSecondary, fontSize: typography.metaSize },
  action: { color: colors.textSecondary, fontSize: typography.metaSize }
}))
