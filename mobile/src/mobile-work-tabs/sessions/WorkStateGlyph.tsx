import { Activity, CircleCheck, CircleDashed, MessageCircleQuestion } from 'lucide-react-native'
import { View } from 'react-native'
import { AGENT_WORKING_COLOR, WorkingRing } from '../../components/AgentStateDot'
import { colors, radii } from '../../theme/mobile-theme'
import { themedStyleSheet } from '../../theme/themed-styles'
import { useMobileColorScheme } from '../../theme/use-mobile-color-scheme'
import type { AgentDotState } from '../../worktree/agent-row-display'

// Desktop's --agent-question (orange-500 dark, orange-600 light) and its completion emerald.
export const WORK_QUESTION_COLOR = { dark: '#f97316', light: '#ea580c' } as const
const DONE = '#10b981'
const SIZE = 13

/**
 * The desktop sidebar's agent-state glyphs at a readable phone size: a spinning arc while working,
 * a question bubble when it waits on you, a check when the turn finished, a dashed ring when its
 * host cannot say. Small dots remain for blocked, failed, interrupted and idle, as on desktop.
 */
export function WorkStateGlyph({ state }: { state: AgentDotState }) {
  const scheme = useMobileColorScheme()
  switch (state) {
    case 'working':
      return (
        <View style={styles.box}>
          <WorkingRing color={AGENT_WORKING_COLOR} style={styles.ring} />
        </View>
      )
    case 'monitoring':
      return (
        <View style={styles.box}>
          <Activity size={SIZE} color={AGENT_WORKING_COLOR} />
        </View>
      )
    case 'waiting':
      return (
        <View style={styles.box}>
          <MessageCircleQuestion size={SIZE + 1} color={WORK_QUESTION_COLOR[scheme]} />
        </View>
      )
    case 'done':
      return (
        <View style={styles.box}>
          <CircleCheck size={SIZE} color={DONE} />
        </View>
      )
    case 'unverifiable':
    case 'unconfirmed':
      return (
        <View style={styles.box}>
          <CircleDashed size={SIZE} color={colors.statusAmber} />
        </View>
      )
    case 'blocked':
    case 'failed':
      return (
        <View style={styles.box}>
          <View style={[styles.dot, { backgroundColor: colors.statusRed }]} />
        </View>
      )
    case 'interrupted':
    case 'idle':
      return (
        <View style={styles.box}>
          <View style={[styles.dot, { backgroundColor: colors.textMuted }]} />
        </View>
      )
  }
}

const styles = themedStyleSheet(() => ({
  box: { width: 16, height: 16, alignItems: 'center', justifyContent: 'center' },
  ring: {
    width: 11,
    height: 11,
    borderRadius: radii.pill,
    borderWidth: 2,
    borderTopColor: 'transparent'
  },
  dot: { width: 7, height: 7, borderRadius: radii.pill }
}))
