import { radii, spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet } from '../theme/themed-styles'

export const localTaskDetailStylesSheet = themedStyleSheet((colors) => ({
  topBar: { paddingHorizontal: spacing.lg },
  topBarSpace: { flex: 1 },
  ref: { color: colors.textMuted, fontFamily: typography.monoFamily, fontSize: 13 },
  content: { width: '100%', paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm
  },
  metaLeft: { flex: 1, minWidth: 0, color: colors.textMuted, fontSize: typography.metaSize },
  metaUpdated: {
    maxWidth: '45%',
    flexShrink: 1,
    minWidth: 0,
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  title: {
    width: '100%',
    color: colors.textPrimary,
    fontSize: typography.titleSize,
    fontWeight: '700'
  },
  attributePair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm
  },
  attributeAction: {
    minHeight: 44,
    maxWidth: '50%',
    minWidth: 0,
    flexShrink: 1,
    justifyContent: 'center'
  },
  attributeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgPanel
  },
  attributeText: { flexShrink: 1, color: colors.textSecondary, fontSize: typography.metaSize },
  unsetPriority: { color: colors.textMuted },
  labels: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  error: { marginTop: spacing.sm }
}))
