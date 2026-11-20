import { ClipboardList } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { formatAgentTypeLabel } from '../../../../src/shared/agent-type-label'
import { AgentStateDot } from '../../components/AgentStateDot'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import {
  LocalTaskCardButton,
  localTaskCardPartStyles as part,
  localTaskCardStyles
} from '../../local-tasks/local-task-card'
import { formatLocalTaskAgo, localTasksCopy } from '../../local-tasks/local-tasks-copy'
import { localTaskSessionSummary } from '../../local-tasks/local-task-session-summary'
import { localTaskStyles } from '../../local-tasks/local-tasks-styles'
import { colors, spacing } from '../../theme/mobile-theme'
import { themedStyleSheet } from '../../theme/themed-styles'
import { useMobileColorScheme } from '../../theme/use-mobile-color-scheme'
import { agentStateLabel } from '../../worktree/agent-row-display'
import type { WorkSession } from './work-session-model'

/** The local tasks' session words where they have one; the agent row's word otherwise. */
function stateLabel(session: WorkSession, copy: ReturnType<typeof localTasksCopy>): string {
  const work = copy.work
  if (session.kind === 'history') {
    return work.sessionStates.exited
  }
  if (session.attention && session.attention.kind !== 'unread-done') {
    return work.attentionKinds[session.attention.kind]
  }
  switch (session.dot) {
    case 'working':
    case 'monitoring':
      return work.sessionStates.working
    case 'waiting':
    case 'blocked':
    case 'done':
    case 'idle':
      return work.sessionStates[session.dot]
    case 'unverifiable':
    case 'unconfirmed':
      return work.sessionStates.unverifiable
    case 'interrupted':
    case 'failed':
      return agentStateLabel(session.dot)
  }
}

/**
 * One session as the local tasks' "Needs you" card draws a task: the task's name leads (with the
 * task glyph), the state line carries the dot, the session's own name, agent and host, then its
 * last words. A session waiting on the user gets the card's own actions.
 */
export function WorkSessionCard(props: {
  session: WorkSession
  first: boolean
  now: number
  /** Named only when more than one desktop is paired, or this one is out of contact. */
  hostLabel: string | null
  offline: boolean
  onOpen: (session: WorkSession) => void
  onSnooze?: (session: WorkSession) => void
}) {
  const t = useMobileTranslation()
  useMobileColorScheme()
  const copy = localTasksCopy()
  const work = copy.work
  const { session, offline } = props
  const waiting = !offline && session.bucket === 'attention'
  const label =
    offline && props.hostLabel ? work.card.hostOffline(props.hostLabel) : stateLabel(session, copy)
  const toneStyle =
    !offline && (waiting || session.bucket === 'running')
      ? part.attention
      : session.dot === 'failed' && !offline
        ? styles.failed
        : part.muted
  const sessionName = session.title || (session.agent ? formatAgentTypeLabel(session.agent) : '')
  const detail = [
    session.task ? sessionName : t('workTabs.sessions.noTask', 'No task'),
    session.agent ? formatAgentTypeLabel(session.agent) : null,
    // Out of contact, the state word already names the host.
    offline ? null : props.hostLabel
  ]
    .filter(Boolean)
    .join(' · ')
  const message = session.message ? localTaskSessionSummary(session.message) : null
  return (
    <View
      style={[part.cardBlock, props.first && part.cardBlockFirst, offline && styles.offline]}
      testID={`work-session-${session.key}`}
    >
      <View style={part.card}>
        <Pressable
          style={({ pressed }) => [part.cardMain, pressed && part.pressed]}
          onPress={() => props.onOpen(session)}
          accessibilityRole="button"
          accessibilityLabel={[session.task?.title ?? sessionName, label].join(', ')}
        >
          <View style={styles.titleLine}>
            {session.task ? (
              <ClipboardList size={16} color={colors.textSecondary} style={styles.taskIcon} />
            ) : null}
            <Text style={[part.title, styles.title]} numberOfLines={2}>
              {session.task?.title ?? sessionName}
            </Text>
            <Text style={localTaskStyles.meta}>
              {formatLocalTaskAgo(copy, session.at, props.now)}
            </Text>
          </View>
          <View style={part.metaLine}>
            <AgentStateDot state={offline ? 'unverifiable' : session.dot} />
            <Text style={[part.kind, toneStyle]} numberOfLines={1}>
              {label}
            </Text>
            {detail ? (
              <Text style={[localTaskStyles.meta, part.shrink]} numberOfLines={1}>
                · {detail}
              </Text>
            ) : null}
          </View>
          {message ? (
            <Text
              style={[
                waiting ? localTaskCardStyles.question : part.body,
                (session.kind === 'history' || offline) && part.dim
              ]}
              numberOfLines={waiting ? 3 : 2}
            >
              {message}
            </Text>
          ) : null}
        </Pressable>
        {waiting ? (
          <View style={localTaskCardStyles.actions}>
            <LocalTaskCardButton
              label={work.card.openFullSession}
              icon="open"
              onPress={() => props.onOpen(session)}
            />
            {session.attention && props.onSnooze ? (
              <LocalTaskCardButton
                label={work.card.remindLater}
                icon="later"
                onPress={() => props.onSnooze?.(session)}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  )
}

const styles = themedStyleSheet(() => ({
  titleLine: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  taskIcon: { marginTop: 1 },
  title: { flex: 1, minWidth: 0 },
  failed: { color: colors.statusRed },
  offline: { opacity: 0.55 }
}))
