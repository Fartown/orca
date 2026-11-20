import { ClipboardList } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { formatAgentTypeLabel } from '../../../../src/shared/agent-type-label'
import { HostKindIcon } from '../../components/HostKindIcon'
import { MobileAgentIcon } from '../../components/MobileAgentIcon'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { LocalTaskCardButton, localTaskCardStyles } from '../../local-tasks/local-task-card'
import { formatLocalTaskAgo, localTasksCopy } from '../../local-tasks/local-tasks-copy'
import { localTaskSessionSummary } from '../../local-tasks/local-task-session-summary'
import { colors, radii, spacing, typography } from '../../theme/mobile-theme'
import { themedStyleSheet } from '../../theme/themed-styles'
import { useMobileColorScheme } from '../../theme/use-mobile-color-scheme'
import { agentStateLabel } from '../../worktree/agent-row-display'
import type { WorkSession } from './work-session-model'
import { WORK_QUESTION_COLOR, WorkStateGlyph } from './WorkStateGlyph'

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
 * One session, drawn in the desktop sidebar's agent-row language: the task's name leads (with the
 * task glyph); under it the state glyph and word, the session's own name with its agent's mark,
 * and the host as a chip; then its last words. A session waiting on the user gets the local task
 * card's own actions. Flat on the screen: rows part by space, not by panels and rules.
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
  const scheme = useMobileColorScheme()
  const copy = localTasksCopy()
  const work = copy.work
  const { session, offline } = props
  const waiting = !offline && session.bucket === 'attention'
  const label =
    offline && props.hostLabel ? work.card.hostOffline(props.hostLabel) : stateLabel(session, copy)
  const toneStyle = offline
    ? styles.toneMuted
    : waiting
      ? { color: WORK_QUESTION_COLOR[scheme] }
      : session.bucket === 'running'
        ? styles.toneWorking
        : session.dot === 'failed'
          ? styles.toneFailed
          : session.dot === 'done'
            ? styles.toneDone
            : styles.toneMuted
  const agentLabel = session.agent ? formatAgentTypeLabel(session.agent) : null
  const sessionName = session.title || agentLabel || ''
  const message = session.message ? localTaskSessionSummary(session.message) : null
  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        !props.first && styles.rowSpaced,
        pressed && styles.pressed,
        offline && styles.offline
      ]}
      onPress={() => props.onOpen(session)}
      accessibilityRole="button"
      accessibilityLabel={[session.task?.title ?? sessionName, label].join(', ')}
      testID={`work-session-${session.key}`}
    >
      <View style={styles.titleLine}>
        {session.task ? (
          <ClipboardList size={15} color={colors.textMuted} style={styles.taskIcon} />
        ) : null}
        <Text style={styles.title} numberOfLines={2}>
          {session.task?.title ?? sessionName}
        </Text>
        <Text style={styles.time}>{formatLocalTaskAgo(copy, session.at, props.now)}</Text>
      </View>
      <View style={styles.stateLine}>
        <WorkStateGlyph state={offline ? 'unverifiable' : session.dot} />
        <Text style={[styles.state, toneStyle]} numberOfLines={1}>
          {label}
        </Text>
        <View style={styles.who}>
          {session.agent ? <MobileAgentIcon agentId={session.agent} size={13} /> : null}
          <Text style={styles.sessionName} numberOfLines={1}>
            {session.task ? (
              <>
                {sessionName}
                {agentLabel && session.title ? (
                  <Text style={styles.agentName}>{` - ${agentLabel}`}</Text>
                ) : null}
              </>
            ) : (
              <Text style={styles.agentName}>
                {[agentLabel, t('workTabs.sessions.noTask', 'No task')].filter(Boolean).join(' · ')}
              </Text>
            )}
          </Text>
        </View>
        {props.hostLabel && !offline ? (
          <View style={styles.hostChip}>
            <HostKindIcon hostId={undefined} size={10} />
            <Text style={styles.hostChipText} numberOfLines={1}>
              {props.hostLabel}
            </Text>
          </View>
        ) : null}
      </View>
      {message ? (
        <Text
          style={[
            styles.message,
            waiting && styles.question,
            (session.kind === 'history' || offline) && styles.dim
          ]}
          numberOfLines={waiting ? 3 : 2}
        >
          {message}
        </Text>
      ) : null}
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
    </Pressable>
  )
}

// Desktop's question and completion hues (see WorkStateGlyph); the rest are mobile-theme tokens.
const styles = themedStyleSheet(() => ({
  row: { paddingHorizontal: spacing.lg, paddingVertical: 10, gap: 5 },
  rowSpaced: { marginTop: 2 },
  pressed: { backgroundColor: colors.bgRaised },
  offline: { opacity: 0.5 },
  titleLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  taskIcon: { marginTop: 2 },
  title: {
    flex: 1,
    minWidth: 0,
    color: colors.textPrimary,
    fontSize: typography.bodySize + 1,
    lineHeight: 20,
    fontWeight: '600'
  },
  time: {
    color: colors.textMuted,
    fontSize: typography.metaSize,
    lineHeight: 20,
    fontVariant: ['tabular-nums']
  },
  stateLine: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 18 },
  state: { fontSize: typography.metaSize + 1, fontWeight: '600', flexShrink: 0 },
  toneWorking: { color: colors.statusAmber },
  toneDone: { color: colors.textSecondary },
  toneFailed: { color: colors.statusRed },
  toneMuted: { color: colors.textMuted },
  who: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1, minWidth: 0 },
  sessionName: { flexShrink: 1, color: colors.textSecondary, fontSize: typography.metaSize + 1 },
  agentName: { color: colors.textMuted },
  hostChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 0,
    maxWidth: 110,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.inputBorder
  },
  hostChipText: { flexShrink: 1, color: colors.textSecondary, fontSize: typography.metaSize - 1 },
  message: { color: colors.textSecondary, fontSize: typography.metaSize + 1, lineHeight: 19 },
  question: { color: colors.textPrimary, fontSize: typography.bodySize, lineHeight: 20 },
  dim: { color: colors.textMuted }
}))
