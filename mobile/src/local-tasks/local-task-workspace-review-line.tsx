import { translate, type Translate } from '../i18n/mobile-i18n'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useThemedStyles } from '../theme/themed-styles'
import { StyleSheet, Text, View } from 'react-native'
import { GitPullRequest } from 'lucide-react-native'
import { prStateColor } from '../worktree/row-presentation/WorktreeMetaGlyphs'

import { localTasksCopy } from './local-tasks-copy'
import type { LocalTaskWorkspaceReview } from './local-task-workspace-row'
import { localTaskStylesSheet } from './local-tasks-styles'

/** "PR #231 merged", as the host has it; out of contact the state is not claimed as current. */
export function localTaskReviewLabel(
  review: LocalTaskWorkspaceReview,
  inContact: boolean,
  t: Translate = translate
): string {
  const work = localTasksCopy(t).work
  const label = review.kind === 'pr' ? work.review.pr(review.number) : work.review.mr(review.number)
  const state = review.state.toLowerCase()
  return !inContact
    ? work.review.unverifiable(label)
    : state === 'open' || state === 'draft' || state === 'merged' || state === 'closed'
      ? work.review[state](label)
      : label
}

/**
 * The workspace's PR or MR as its host has it, with its checks (REQ-012), colored as the host
 * list's PR chip. Out of contact the cached state is not claimed as current.
 */
export function LocalTaskWorkspaceReviewLine(props: {
  review: LocalTaskWorkspaceReview
  inContact: boolean
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const localTaskStyles = useThemedStyles(localTaskStylesSheet)
  const work = localTasksCopy(t).work
  const { review } = props
  const said = localTaskReviewLabel(review, props.inContact, t)
  const checks =
    props.inContact && review.checks && review.checks !== 'neutral'
      ? work.checks[review.checks]
      : null
  return (
    <View style={styles.review} testID="local-task-workspace-review">
      <GitPullRequest
        size={12}
        color={props.inContact ? prStateColor(review.state, colors) : colors.textMuted}
      />
      <Text style={localTaskStyles.meta} numberOfLines={1}>
        {[said, checks].filter(Boolean).join(' · ')}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  review: { flexDirection: 'row', alignItems: 'center', gap: 4 }
})
