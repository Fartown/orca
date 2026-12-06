import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { Sparkles } from 'lucide-react-native'
import type { LocalTaskRecommendation } from '../../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { useHostProfile } from '../../host-catalog/use-host-profile'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { spacing, typography } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { localTasksCopy } from '../local-tasks-copy'
import type { LocalTaskStripData } from '../use-local-task-session-strip'
import { localTaskRecommendationCopy } from './local-task-recommendation-copy'
import { CandidateRow, RecommendationAction, TaskLine } from './local-task-recommendation-controls'
import {
  localTaskRefAndStatus,
  localTaskRecommendationPlace,
  localTaskSuggestionLine
} from './local-task-recommendation-view'
import { confirmAsRecommended } from './mobile-recommendation-actions'
import { useMobileRecommendationActions } from './use-mobile-recommendation-actions'

type Library = {
  client: RpcClient | null
  data: LocalTaskStripData | null
  /** In contact and current: only then can an answer be sent. */
  live: boolean
  reload: () => void
}

/**
 * A pending recommendation in the session card (m2, m3): what the host suggests, why, and the
 * answers. Out of contact it still shows, with the answers off and the reason said (m4).
 */
export function LocalTaskRecommendationSection(props: {
  recommendation: LocalTaskRecommendation
  library: Library
  /** The paired host the route came through; its stored name says where the library is. */
  pairedHostId: string
  /** A server library's name; null when the library is the paired host's own. */
  serverName: string | null
  onEdit: () => void
  onPickAnother: () => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const copy = localTaskRecommendationCopy(t)
  const statusNames = localTasksCopy(t).defaultStatusNames
  const { recommendation, library } = props
  const tasks = library.data?.tasks ?? []
  const projects = library.data?.projects ?? []
  const actions = useMobileRecommendationActions({
    client: library.client,
    tasks,
    onSettled: library.reload
  })
  const [picked, setPicked] = useState<string | null>(null)
  const profile = useHostProfile(props.serverName === null ? props.pairedHostId : '')
  const hostName = props.serverName ?? profile?.name ?? null
  const draft = recommendation.draft
  if (!draft) {
    return null
  }
  const existing = draft.kind === 'existing' ? tasks.find((task) => task.id === draft.taskId) : null
  const candidates =
    draft.kind === 'choose'
      ? draft.candidateIds.flatMap((id) => tasks.filter((task) => task.id === id))
      : []
  const answerable = library.live && !actions.busy
  const heading =
    draft.kind === 'new'
      ? copy.suggestNew
      : draft.kind === 'existing'
        ? copy.suggestExisting
        : copy.suggestChoose
  const confirm = () =>
    void actions.confirm(confirmAsRecommended(recommendation, statusNames, picked ?? undefined))
  return (
    <View style={styles.section} testID="local-task-recommendation">
      <View style={styles.heading}>
        <Sparkles size={13} color={colors.textMuted} />
        <Text style={styles.headingText}>{heading}</Text>
      </View>
      {draft.kind === 'choose' ? (
        candidates.map((task) => (
          <CandidateRow
            key={task.id}
            task={task}
            meta={localTaskRefAndStatus(task, projects)}
            picked={picked === task.id}
            onPress={() => setPicked(task.id)}
          />
        ))
      ) : (
        <TaskLine
          title={existing ? existing.title : draft.kind === 'new' ? draft.task.title : ''}
          meta={
            existing
              ? localTaskRefAndStatus(existing, projects)
              : draft.kind === 'new'
                ? localTaskRecommendationPlace(draft, tasks, projects, copy)
                : ''
          }
        />
      )}
      {draft.reason ? (
        <Text style={styles.reason} numberOfLines={2}>
          {draft.reason}
        </Text>
      ) : null}
      {library.live ? null : (
        <Text style={styles.offline}>
          {hostName ? copy.offline(hostName) : copy.offlineUnnamed}
        </Text>
      )}
      {actions.error ? <Text style={styles.error}>{actions.error}</Text> : null}
      <View style={styles.actions}>
        <RecommendationAction
          label={copy.decline}
          disabled={!answerable}
          onPress={() => void actions.dismiss(recommendation)}
        />
        {draft.kind === 'existing' ? (
          <RecommendationAction
            label={copy.pickAnother}
            disabled={!answerable}
            onPress={props.onPickAnother}
          />
        ) : (
          <RecommendationAction label={copy.edit} disabled={!answerable} onPress={props.onEdit} />
        )}
        <View style={styles.spacer} />
        <RecommendationAction
          primary
          label={draft.kind === 'new' ? copy.createAndLink : copy.link}
          disabled={!answerable || (draft.kind === 'choose' && picked === null)}
          onPress={confirm}
        />
      </View>
    </View>
  )
}

/** A linked task's new suggestion under the task line (m6): applied only when the user says so. */
export function LocalTaskRecommendationSuggestion(props: {
  recommendation: LocalTaskRecommendation
  library: Library
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const copy = localTaskRecommendationCopy(t)
  const { recommendation, library } = props
  const tasks = library.data?.tasks ?? []
  const actions = useMobileRecommendationActions({
    client: library.client,
    tasks,
    onSettled: library.reload
  })
  const answerable = library.live && !actions.busy
  if (!recommendation.suggestion) {
    return null
  }
  return (
    <View style={styles.suggestion} testID="local-task-recommendation-suggestion">
      <View style={styles.suggestionLine}>
        <Sparkles size={13} color={colors.textMuted} style={styles.suggestionIcon} />
        <Text style={styles.suggestionText}>
          {localTaskSuggestionLine(recommendation.suggestion, tasks, copy)}
        </Text>
      </View>
      {actions.error ? <Text style={styles.error}>{actions.error}</Text> : null}
      <View style={[styles.actions, styles.actionsEnd]}>
        <RecommendationAction
          label={copy.ignore}
          disabled={!answerable}
          onPress={() => void actions.resolve(recommendation, 'ignore')}
        />
        <RecommendationAction
          primary
          label={copy.apply}
          disabled={!answerable}
          onPress={() => void actions.resolve(recommendation, 'apply')}
        />
      </View>
    </View>
  )
}

/** The host is working out a recommendation for this session. */
export function LocalTaskRecommendationAnalyzing() {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  return (
    <View style={styles.heading} testID="local-task-recommendation-analyzing">
      <Sparkles size={13} color={colors.textMuted} />
      <Text style={styles.headingText}>{localTaskRecommendationCopy(t).analyzing}</Text>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  section: { width: '100%', gap: spacing.sm },
  heading: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  headingText: { color: colors.textSecondary, fontSize: typography.metaSize },
  reason: { color: colors.textSecondary, fontSize: typography.metaSize, lineHeight: 18 },
  offline: { color: colors.statusAmberText, fontSize: typography.metaSize, lineHeight: 18 },
  error: { color: colors.statusRed, fontSize: typography.metaSize, lineHeight: 18 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actionsEnd: { justifyContent: 'flex-end' },
  spacer: { flex: 1 },
  suggestion: { gap: spacing.sm },
  suggestionLine: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  suggestionIcon: { marginTop: 2 },
  suggestionText: { flex: 1, color: colors.textSecondary, fontSize: typography.metaSize }
}))
