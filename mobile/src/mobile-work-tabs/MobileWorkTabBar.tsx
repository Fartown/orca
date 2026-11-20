import { ClipboardList, FolderGit2, MessagesSquare, type LucideIcon } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useSoftKeyboard } from '../platform/keyboard-occlusion'
import { triggerSelection } from '../platform/haptics'
import { colors, spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet } from '../theme/themed-styles'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'
import { WORK_TAB_ORDER, type WorkTabId } from './work-tabs-state'

const ICONS: Record<WorkTabId, LucideIcon> = {
  sessions: MessagesSquare,
  tasks: ClipboardList,
  projects: FolderGit2
}

export function MobileWorkTabBar(props: {
  active: WorkTabId
  bottomInset: number
  /** Sessions waiting on the user, shown on the Sessions tab. */
  attentionCount: number
  onSelect: (tab: WorkTabId) => void
  /** The already active tab tapped again. */
  onReselect: (tab: WorkTabId) => void
}) {
  const t = useMobileTranslation()
  useMobileColorScheme()
  // Hidden while typing: the tasks page measures its keyboard inset from the screen bottom.
  const keyboard = useSoftKeyboard()
  if (keyboard.visible) {
    return null
  }
  const labels: Record<WorkTabId, string> = {
    sessions: t('workTabs.tabBar.sessions', 'Sessions'),
    tasks: t('workTabs.tabBar.tasks', 'Tasks'),
    projects: t('workTabs.tabBar.projects', 'Projects')
  }
  return (
    <View
      style={[styles.bar, { paddingBottom: Math.max(props.bottomInset, spacing.sm) }]}
      accessibilityRole="tablist"
    >
      {WORK_TAB_ORDER.map((tab) => {
        const selected = tab === props.active
        const Icon = ICONS[tab]
        const color = selected ? colors.textPrimary : colors.textMuted
        const badge = tab === 'sessions' && props.attentionCount > 0 ? props.attentionCount : null
        return (
          <Pressable
            key={tab}
            testID={`work-tab-${tab}`}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={
              badge === null
                ? labels[tab]
                : t('workTabs.tabBar.sessionsWaiting', '{{label}}, {{count}} waiting', {
                    label: labels[tab],
                    count: badge
                  })
            }
            style={styles.item}
            onPress={() => {
              if (selected) {
                props.onReselect(tab)
                return
              }
              triggerSelection()
              props.onSelect(tab)
            }}
          >
            <View>
              <Icon size={22} color={color} />
              {badge === null ? null : (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
                </View>
              )}
            </View>
            <Text style={[styles.label, { color }, selected && styles.labelSelected]}>
              {labels[tab]}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = themedStyleSheet(() => ({
  bar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.bgBase,
    paddingTop: 6
  },
  item: { flex: 1, alignItems: 'center', gap: 3, minHeight: 44 },
  label: { fontSize: typography.metaSize - 1 },
  labelSelected: { fontWeight: '600' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: colors.statusRed,
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeText: { color: colors.onStatusRed, fontSize: typography.metaSize - 1, fontWeight: '600' }
}))
