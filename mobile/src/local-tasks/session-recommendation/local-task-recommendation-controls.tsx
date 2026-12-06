import { Pressable, Text, View } from 'react-native'
import { Check, ClipboardList } from 'lucide-react-native'
import type { LocalTask } from '../../../../src/shared/local-tasks/local-task-types'
import { radii, spacing, typography } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'

/** One answer on the card: a pill, filled for the main one. */
export function RecommendationAction(props: {
  label: string
  primary?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const styles = useThemedStyles(controlStylesSheet)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: props.disabled === true }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.action,
        props.primary && styles.actionPrimary,
        pressed && styles.pressed,
        props.disabled && styles.disabled
      ]}
    >
      <Text style={[styles.actionText, props.primary && styles.actionTextPrimary]}>
        {props.label}
      </Text>
    </Pressable>
  )
}

/** A task as the card names it: title, then its ref or where it would go. */
export function TaskLine(props: { title: string; meta: string }) {
  const styles = useThemedStyles(controlStylesSheet)
  const colors = useMobileColors()
  return (
    <View style={styles.taskLine}>
      <ClipboardList size={16} color={colors.textSecondary} />
      <View style={styles.taskIdentity}>
        <Text style={styles.taskTitle} numberOfLines={2}>
          {props.title}
        </Text>
        <Text style={styles.taskMeta} numberOfLines={1}>
          {props.meta}
        </Text>
      </View>
    </View>
  )
}

/** One of a `choose` draft's candidates, picked by tapping it. */
export function CandidateRow(props: {
  task: LocalTask
  meta: string
  picked: boolean
  onPress: () => void
}) {
  const styles = useThemedStyles(controlStylesSheet)
  const colors = useMobileColors()
  return (
    <Pressable
      style={({ pressed }) => [styles.taskLine, pressed && styles.pressed]}
      accessibilityRole="radio"
      accessibilityState={{ checked: props.picked }}
      accessibilityLabel={`${props.task.title}, ${props.task.ref}`}
      onPress={props.onPress}
    >
      <ClipboardList size={16} color={colors.textSecondary} />
      <View style={styles.taskIdentity}>
        <Text style={styles.taskTitle} numberOfLines={2}>
          {props.task.title}
        </Text>
        <Text style={styles.taskMeta} numberOfLines={1}>
          {props.meta}
        </Text>
      </View>
      {props.picked ? <Check size={16} color={colors.textPrimary} /> : null}
    </Pressable>
  )
}

const controlStylesSheet = themedStyleSheet((colors) => ({
  taskLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  taskIdentity: { flex: 1, gap: spacing.xs },
  taskTitle: { color: colors.textPrimary, fontSize: typography.bodySize, fontWeight: '600' },
  taskMeta: { color: colors.textMuted, fontSize: typography.metaSize },
  action: {
    paddingVertical: spacing.xsm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.cardPillFill
  },
  actionPrimary: { backgroundColor: colors.textPrimary },
  actionText: { color: colors.textPrimary, fontSize: typography.metaSize, fontWeight: '600' },
  actionTextPrimary: { color: colors.bgBase },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 }
}))
