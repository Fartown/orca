import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { groupLocalTaskPendingDrafts } from '../../../../src/shared/local-tasks/session-recommendation/local-task-pending-drafts'
import type { LocalTaskRecommendation } from '../../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { spacing, typography } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { localTaskCardStylesSheet } from '../local-task-card'
import type { LocalTaskFormMode } from '../local-task-form-state'
import { localTasksCopy } from '../local-tasks-copy'
import { localTaskStylesSheet } from '../local-tasks-styles'
import type { LocalTasksLibrary } from '../use-local-tasks-library'
import { LocalTaskPendingDraftReviewDrawer } from './local-task-pending-draft-review-drawer'
import {
  LocalTaskPendingDraftRow,
  type LocalTaskPendingDraftSite
} from './local-task-pending-draft-row'
import { localTaskPendingDraftsCopy } from './local-task-pending-drafts-copy'
import { localTaskRecommendationNewTask } from './local-task-recommendation-draft'

type Entry = { row: LocalTaskRecommendation }

/**
 * The "To confirm" segment: sessions whose task draft nobody answered yet, those still open, those
 * that ended, and, folded, those that ended two weeks ago or more.
 */
export function LocalTaskPendingDraftsView(props: {
  library: LocalTasksLibrary
  site: LocalTaskPendingDraftSite
  now: number
  canWrite: boolean
  bottomInset: number
  onNavigate: (href: string) => void
  /** Opens the page's task form on the draft; saving there confirms it. */
  onEdit: (mode: LocalTaskFormMode) => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const localTaskStyles = useThemedStyles(localTaskStylesSheet)
  const localTaskCardStyles = useThemedStyles(localTaskCardStylesSheet)
  const colors = useMobileColors()
  const copy = localTaskPendingDraftsCopy(t)
  const { library, site } = props
  const drafts = library.pendingDrafts
  const [archiveOpen, setArchiveOpen] = useState(false)
  // Why kept after closing: the drawer stays mounted to slide out.
  const [review, setReview] = useState<{ id: string; open: boolean } | null>(null)
  const entries = (rows: readonly LocalTaskRecommendation[] = []): Entry[] =>
    rows.map((row) => ({ row }))
  const groups = groupLocalTaskPendingDrafts(
    entries(drafts?.recommendations),
    entries(drafts?.closed),
    props.now
  )
  const all = [...groups.open, ...groups.closed, ...groups.archived]
  const connected = site.connState === 'connected'
  const canWrite = props.canWrite && connected
  if (all.length === 0) {
    const failed = Boolean(drafts?.error) && !drafts?.loaded
    return (
      <View style={localTaskStyles.centered}>
        <Text style={localTaskStyles.centeredText} testID="local-task-pending-drafts-message">
          {failed
            ? copy.loadFailed
            : !drafts?.loaded
              ? copy.loading
              : connected
                ? copy.empty
                : copy.unverifiable(site.label)}
        </Text>
        {failed ? (
          <Pressable
            style={localTaskStyles.secondaryButton}
            accessibilityRole="button"
            onPress={library.retryFailed}
          >
            <Text style={localTaskStyles.secondaryButtonText}>{localTasksCopy(t).retry}</Text>
          </Pressable>
        ) : null}
      </View>
    )
  }
  const reviewing = all.find((entry) => entry.row.id === review?.id)?.row ?? null
  const closeReview = () => setReview((current) => current && { ...current, open: false })
  const rows = (list: readonly Entry[]) => (
    <View style={[localTaskStyles.card, localTaskCardStyles.group]}>
      {list.map((entry, at) => (
        <LocalTaskPendingDraftRow
          key={entry.row.id}
          row={entry.row}
          site={site}
          library={library}
          now={props.now}
          canWrite={canWrite}
          first={at === 0}
          onNavigate={props.onNavigate}
          onReview={() => setReview({ id: entry.row.id, open: true })}
        />
      ))}
    </View>
  )
  const section = (title: string, list: readonly Entry[]) =>
    list.length > 0 ? (
      <View>
        <Text style={styles.heading}>
          {title} <Text style={styles.count}>{list.length}</Text>
        </Text>
        {rows(list)}
      </View>
    ) : null
  const Chevron = archiveOpen ? ChevronDown : ChevronRight
  return (
    <>
      <ScrollView contentContainerStyle={{ paddingBottom: props.bottomInset + 96 }}>
        {connected ? null : (
          <Text
            style={[localTaskStyles.hint, localTaskStyles.attentionStale]}
            testID="local-task-pending-drafts-stale"
          >
            {copy.unverifiable(site.label)}
          </Text>
        )}
        {section(copy.open, groups.open)}
        {section(copy.closed, groups.closed)}
        {groups.archived.length > 0 ? (
          <View>
            <Pressable
              style={styles.archive}
              accessibilityRole="button"
              accessibilityState={{ expanded: archiveOpen }}
              testID="local-task-pending-drafts-archive"
              onPress={() => setArchiveOpen(!archiveOpen)}
            >
              <Chevron size={14} color={colors.textMuted} />
              <Text style={styles.archiveText}>{copy.archive(groups.archived.length)}</Text>
            </Pressable>
            {archiveOpen ? rows(groups.archived) : null}
          </View>
        ) : null}
      </ScrollView>
      {reviewing ? (
        <LocalTaskPendingDraftReviewDrawer
          key={reviewing.id}
          visible={review?.open === true}
          row={reviewing}
          site={site}
          library={library}
          canWrite={canWrite}
          onEdit={() => {
            closeReview()
            if (reviewing.draft) {
              props.onEdit({
                kind: 'recommendation',
                recommendation: reviewing,
                newTask: localTaskRecommendationNewTask(reviewing.draft)
              })
            }
          }}
          onClose={closeReview}
        />
      ) : null}
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  heading: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    color: colors.textSecondary,
    fontSize: typography.metaSize,
    fontWeight: '600'
  },
  count: { color: colors.textMuted, fontWeight: '400' },
  archive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm
  },
  archiveText: { color: colors.textMuted, fontSize: typography.metaSize }
}))
