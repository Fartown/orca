import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { Square, SquareCheck } from 'lucide-react-native'
import { spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { localTasksCopy } from './local-tasks-copy'
import { localTaskStylesSheet } from './local-tasks-styles'
import type { OrcaProjectChoice } from './use-orca-project-choices'

export type LocalTaskProjectRowState = { selected: boolean; prefix: string; error: string | null }

/** One row per repository: a tick, its name, what already uses it, and an editable prefix. */
export function LocalTaskProjectRepoRows(props: {
  suggestions: readonly { choice: OrcaProjectChoice; prefix: string }[]
  rowOf: (id: string, suggested: string) => LocalTaskProjectRowState
  onPatch: (id: string, suggested: string, patch: Partial<LocalTaskProjectRowState>) => void
  /** The task projects already tracking a repository, said as a hint (D-008). */
  linkedNames: (orcaProjectId: string) => string[]
  disabled: boolean
}) {
  const t = useMobileTranslation()
  const localTaskStyles = useThemedStyles(localTaskStylesSheet)
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const copy = localTasksCopy(t)
  return (
    <View style={[localTaskStyles.card, styles.gap]}>
      {props.suggestions.map(({ choice, prefix: suggested }, index) => {
        const row = props.rowOf(choice.id, suggested)
        const linked = props.linkedNames(choice.id)
        const Box = row.selected ? SquareCheck : Square
        return (
          <View
            key={choice.id}
            style={[styles.repoRow, index === 0 && localTaskStyles.cardRowFirst]}
          >
            <View style={styles.repoLine}>
              <Pressable
                testID={`local-tasks-new-project-${choice.id}`}
                style={styles.repoPick}
                disabled={props.disabled}
                onPress={() =>
                  props.onPatch(choice.id, suggested, { selected: !row.selected, error: null })
                }
                accessibilityRole="checkbox"
                accessibilityState={{ checked: row.selected, disabled: props.disabled }}
                accessibilityLabel={choice.displayName}
              >
                <Box size={18} color={row.selected ? colors.textPrimary : colors.textSecondary} />
                <View style={styles.choiceText}>
                  <Text style={localTaskStyles.body} numberOfLines={1}>
                    {choice.displayName}
                  </Text>
                  <Text style={localTaskStyles.meta} numberOfLines={1}>
                    {linked.length > 0
                      ? copy.orcaProjectLinked(linked.join(', '))
                      : choice.setupNames.join(' · ')}
                  </Text>
                </View>
              </Pressable>
              <TextInput
                style={[localTaskStyles.input, styles.prefixInput]}
                value={row.prefix}
                editable={!props.disabled}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={10}
                accessibilityLabel={copy.prefixFor(choice.displayName)}
                onChangeText={(value) =>
                  props.onPatch(choice.id, suggested, { prefix: value.toUpperCase(), error: null })
                }
              />
            </View>
            {row.error ? (
              <Text style={[localTaskStyles.errorText, styles.rowError]}>{row.error}</Text>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  gap: { marginTop: spacing.md },
  repoRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
    gap: 4
  },
  repoLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  repoPick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  prefixInput: { width: 96 },
  rowError: { paddingLeft: 26 },
  choiceText: { flex: 1, gap: 2 }
}))
