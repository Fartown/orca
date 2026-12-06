import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { Pressable, Text, View } from 'react-native'
import { ChevronDown, ChevronRight, Clock } from 'lucide-react-native'
import type {
  LocalTask,
  LocalTaskStatusDef
} from '../../../src/shared/local-tasks/local-task-types'
import { spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { LocalTaskListGroup } from './local-task-list-projection'

/**
 * Which group counts a task: the quiet group its own tasks, every other group the rest of its
 * status, so a quiet task is counted once, where it is shown.
 */
export function localTaskListGroupOwner(
  groups: readonly LocalTaskListGroup[],
  lookup: ReadonlyMap<string, LocalTaskStatusDef>
): (group: LocalTaskListGroup, task: LocalTask) => boolean {
  const quietIds = new Set(
    groups
      .filter((group) => group.quiet)
      .flatMap((group) =>
        group.rows.flatMap((row) => [row.task.id, ...row.subtasks.map((line) => line.task.id)])
      )
  )
  return (group, task) =>
    group.quiet
      ? quietIds.has(task.id)
      : !quietIds.has(task.id) &&
        (group.status
          ? task.statusId === group.status.id
          : lookup.get(task.statusId)?.category === group.category)
}

/** The quiet group's heading: a clock, its count, and why the tasks are here (d15). */
export function LocalTaskQuietGroupHeader(props: {
  count: number
  folded: boolean
  onToggle: () => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  return (
    <Pressable
      style={styles.header}
      onPress={props.onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: !props.folded }}
      testID="local-tasks-quiet-group"
    >
      <View style={styles.line}>
        {props.folded ? (
          <ChevronRight size={14} color={colors.textMuted} />
        ) : (
          <ChevronDown size={14} color={colors.textMuted} />
        )}
        <Clock size={15} color={colors.textSecondary} />
        <Text style={styles.title}>{t('localTasks.quiet.title', 'Quiet lately')}</Text>
        <Text style={styles.count}>{props.count}</Text>
      </View>
      <Text style={styles.hint}>
        {t(
          'localTasks.quiet.hint',
          'No activity for 7 days; the status stays. A new session moves it back.'
        )}
      </Text>
    </Pressable>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  header: {
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { color: colors.textPrimary, fontSize: typography.bodySize, fontWeight: '600' },
  count: { color: colors.textMuted, fontSize: typography.metaSize },
  hint: {
    color: colors.textMuted,
    fontSize: typography.metaSize,
    lineHeight: 18,
    paddingLeft: spacing.lg + spacing.sm
  }
}))
