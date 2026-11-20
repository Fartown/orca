import { CircleUserRound, Plus } from 'lucide-react-native'
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Alert, Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { LocalTaskAttentionItem } from '../../../../src/shared/local-tasks/local-task-link-types'
import {
  LOCAL_TASK_SNOOZE_PRESETS,
  localTaskSnoozeUntil,
  type LocalTaskSnoozePreset
} from '../../../../src/shared/local-tasks/local-task-snooze-presets'
import { mobileAccountsRouteTarget } from '../../accounts/mobile-accounts-route'
import { ActionSheetModal } from '../../components/ActionSheetModal'
import { LoadingSpinner } from '../../components/LoadingSpinner'
import { MobileSegmentedControl } from '../../components/MobileSegmentedControl'
import { PickerModal } from '../../components/PickerModal'
import { useConnectedHostPicker } from '../../components/use-connected-host-picker'
import type { MobileHomeData } from '../../home/MobileHomeScreen'
import { useNow } from '../../hooks/use-now'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import {
  createLocalTaskOperationIds,
  sendLocalTaskWrite
} from '../../local-tasks/local-task-operation-ids'
import { createLocalTasksApi } from '../../local-tasks/local-tasks-api'
import { localTasksCopy } from '../../local-tasks/local-tasks-copy'
import { localTaskStyles } from '../../local-tasks/local-tasks-styles'
import { useOpenHostStackRoute } from '../../navigation/use-open-host-stack-route'
import { useOpenMobileSession } from '../../session/use-open-mobile-session'
import type { RpcClient } from '../../transport/rpc-client'
import { colors, radii, spacing, typography } from '../../theme/mobile-theme'
import { themedStyleSheet } from '../../theme/themed-styles'
import { useMobileColorScheme } from '../../theme/use-mobile-color-scheme'
import { newWorkspaceOverlayHref } from '../../new-workspace/new-workspace-overlay-route'
import { useWorkSessions } from './use-work-sessions'
import { WorkSessionCard } from './WorkSessionCard'
import {
  sessionsInSegment,
  withHostContact,
  workSessionInContact,
  workSessionDay,
  type WorkSession,
  type WorkSessionDay,
  type WorkSessionSegment
} from './work-session-model'

const PAGE = 10

/** The "Remind me later" write of the task library's "Needs you" card, for one waiting session. */
async function snoozeAttention(
  client: RpcClient,
  item: LocalTaskAttentionItem,
  choice: LocalTaskSnoozePreset
): Promise<void> {
  const until = localTaskSnoozeUntil(choice, new Date())
  if (until === null) {
    return
  }
  await sendLocalTaskWrite(
    createLocalTaskOperationIds(),
    { itemKey: item.key, taskSessionId: item.taskSessionId, until },
    createLocalTasksApi(client).snooze
  )
}

const SEGMENTS: readonly WorkSessionSegment[] = ['all', 'running', 'attention', 'ended']

export function WorkSessionsTab(props: {
  data: MobileHomeData
  inView: boolean
  onAttentionCount: (count: number) => void
}) {
  const t = useMobileTranslation()
  useMobileColorScheme()
  const { data } = props
  const work = localTasksCopy().work
  const state = useWorkSessions(data.allClients, props.inView)
  const [segment, setSegment] = useState<WorkSessionSegment>('all')
  const [shown, setShown] = useState<Record<WorkSessionSegment, number>>({
    all: PAGE,
    running: PAGE,
    attention: PAGE,
    ended: PAGE
  })
  const [snoozing, setSnoozing] = useState<WorkSession | null>(null)
  const now = useNow()
  const openSession = useOpenMobileSession()
  const openHostStackRoute = useOpenHostStackRoute()
  const accountPicker = useConnectedHostPicker(data.connectedHosts)

  const sessions = useMemo(
    () => withHostContact(state.sessions, (hostId) => data.hostStates[hostId] === 'connected'),
    [state.sessions, data.hostStates]
  )
  const listed = useMemo(() => sessionsInSegment(sessions, segment), [sessions, segment])
  const counts = useMemo(
    () => ({
      running: sessionsInSegment(sessions, 'running').length,
      attention: sessionsInSegment(sessions, 'attention').length
    }),
    [sessions]
  )
  const { onAttentionCount } = props
  useEffect(() => onAttentionCount(counts.attention), [counts.attention, onAttentionCount])

  const limit = shown[segment]
  const visible = listed.slice(0, limit)
  const historyCounts = segment === 'all' || segment === 'ended'
  const hasMore = listed.length > limit || (historyCounts && state.historyMayHaveMore)
  const loadMore = () => {
    if (listed.length <= limit + PAGE && historyCounts && state.historyMayHaveMore) {
      state.loadMoreHistory()
    }
    if (listed.length > limit) {
      setShown((previous) => ({ ...previous, [segment]: previous[segment] + PAGE }))
    }
  }

  const hostNames = useMemo(
    () => new Map(data.sortedHostCatalog.map((host) => [host.id, host.personalName ?? host.name])),
    [data.sortedHostCatalog]
  )
  const multiHost = data.sortedHostCatalog.length > 1
  const desktopOnline = (hostId: string) => data.hostStates[hostId] === 'connected'
  const offline = (session: WorkSession) => !workSessionInContact(session, desktopOnline)
  // A relayed server is another machine: always named, and named when it is the one lost.
  const hostLabel = (session: WorkSession) =>
    desktopOnline(session.hostId) && session.server
      ? session.server.label
      : multiHost || offline(session)
        ? (hostNames.get(session.hostId) ?? null)
        : null

  const open = (session: WorkSession) => {
    if (offline(session)) {
      return
    }
    if (session.kind === 'live' && session.worktreeId) {
      openSession({
        hostId: session.hostId,
        worktreeId: session.worktreeId,
        ...(session.paneKey ? { paneKey: session.paneKey } : {}),
        ...(session.server ? { executionHost: session.server.hostId } : {}),
        name: session.task?.title ?? session.title
      })
      return
    }
    if (session.worktreeId) {
      // Resuming a closed session runs through the history page's own resume flow.
      openHostStackRoute(session.hostId, {
        name: '[hostId]/agent-history/[worktreeId]',
        params: { hostId: session.hostId, worktreeId: session.worktreeId, name: session.title }
      })
      return
    }
    Alert.alert(
      t('workTabs.sessions.noWorkspaceTitle', 'Workspace not open'),
      t(
        'workTabs.sessions.noWorkspaceMessage',
        'Open the workspace this session ran in to resume it.'
      )
    )
  }

  const snooze = (session: WorkSession, choice: LocalTaskSnoozePreset) => {
    const entry = data.allClients.find((client) => client.hostId === session.hostId)
    if (session.attention && entry) {
      void snoozeAttention(entry.client, session.attention, choice).then(() =>
        state.refreshHost(session.hostId)
      )
    }
  }

  const segmentLabel = (value: WorkSessionSegment): string => {
    switch (value) {
      case 'all':
        return t('workTabs.sessions.segmentAll', 'All')
      case 'running':
        return t('workTabs.sessions.segmentRunning', 'Running {{count}}', { count: counts.running })
      case 'attention':
        return t('workTabs.sessions.segmentAttention', 'Needs me {{count}}', {
          count: counts.attention
        })
      case 'ended':
        return t('workTabs.sessions.segmentEnded', 'Ended')
    }
  }
  const dayLabel: Record<WorkSessionDay, string> = {
    today: t('workTabs.sessions.today', 'Today'),
    yesterday: t('workTabs.sessions.yesterday', 'Yesterday'),
    week: t('workTabs.sessions.thisWeek', 'This week'),
    earlier: t('workTabs.sessions.earlier', 'Earlier')
  }
  const sections: { day: WorkSessionDay | null; rows: WorkSession[] }[] = []
  for (const session of visible) {
    const day = segment === 'ended' ? workSessionDay(session.at, now) : null
    const last = sections.at(-1)
    if (last && last.day === day) {
      last.rows.push(session)
    } else {
      sections.push({ day, rows: [session] })
    }
  }

  return (
    <SafeAreaView style={styles.fill} edges={['top']}>
      <View style={styles.topBar}>
        <Text style={styles.title} accessibilityRole="header">
          {t('workTabs.tabBar.sessions', 'Sessions')}
        </Text>
        <View style={styles.actions}>
          <TopBarButton
            label={t('workTabs.sessions.newSession', 'New session')}
            disabled={data.connectedHosts.length === 0}
            onPress={() =>
              data.router.push(newWorkspaceOverlayHref(data.connectedHosts.map((host) => host.id)))
            }
          >
            <Plus size={22} color={colors.textSecondary} />
          </TopBarButton>
          <TopBarButton
            label={t('workTabs.sessions.accounts', 'Accounts')}
            disabled={data.connectedHosts.length === 0}
            onPress={() =>
              accountPicker.pickHost((hostId) =>
                openHostStackRoute(hostId, mobileAccountsRouteTarget(hostId))
              )
            }
          >
            <CircleUserRound size={22} color={colors.textSecondary} />
          </TopBarButton>
        </View>
      </View>
      <View style={styles.segments}>
        <MobileSegmentedControl
          tabs
          fill
          selected={segment}
          onSelect={setSegment}
          testIDPrefix="work-sessions-segment-"
          segments={SEGMENTS.map((value) => ({ value, label: segmentLabel(value) }))}
        />
      </View>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.list}
        scrollEventThrottle={64}
        onScroll={(event) => {
          const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent
          if (hasMore && contentOffset.y + layoutMeasurement.height > contentSize.height - 120) {
            loadMore()
          }
        }}
      >
        {visible.length === 0 ? (
          <View style={localTaskStyles.centered}>
            {state.loaded ? (
              <Text style={localTaskStyles.centeredText}>
                {segment === 'all'
                  ? t('workTabs.sessions.empty', 'No sessions yet. Tap + to start one.')
                  : t('workTabs.sessions.emptySegment', 'No sessions here.')}
              </Text>
            ) : (
              <LoadingSpinner size={20} color={colors.textMuted} />
            )}
          </View>
        ) : (
          sections.map((section, index) => (
            <Fragment key={`${section.day ?? 'all'}-${index}`}>
              {section.day ? (
                <Text style={styles.dayHeading} accessibilityRole="header">
                  {dayLabel[section.day]}
                </Text>
              ) : null}
              <View>
                {section.rows.map((session, at) => (
                  <WorkSessionCard
                    key={session.key}
                    session={session}
                    first={at === 0}
                    now={now}
                    hostLabel={hostLabel(session)}
                    offline={offline(session)}
                    onOpen={open}
                    onSnooze={setSnoozing}
                  />
                ))}
              </View>
            </Fragment>
          ))
        )}
        {visible.length > 0 ? (
          <View style={styles.footer}>
            {hasMore ? (
              <>
                <LoadingSpinner size={16} color={colors.textMuted} />
                <Text style={localTaskStyles.meta}>
                  {t('workTabs.sessions.loadingMore', 'Loading more…')}
                </Text>
              </>
            ) : (
              <Text style={localTaskStyles.meta}>
                {t('workTabs.sessions.noMore', 'No more sessions')}
              </Text>
            )}
          </View>
        ) : null}
      </ScrollView>
      <ActionSheetModal
        visible={snoozing !== null}
        title={work.snoozeTitle}
        actions={LOCAL_TASK_SNOOZE_PRESETS.filter(
          (choice) => localTaskSnoozeUntil(choice, new Date(now)) !== null
        ).map((choice) => ({
          label: work.snoozeChoices[choice],
          onPress: () => snoozing && snooze(snoozing, choice)
        }))}
        onClose={() => setSnoozing(null)}
      />
      <PickerModal
        title={t('workTabs.sessions.accountsHostPicker', 'Show accounts on')}
        {...accountPicker.pickerProps}
      />
    </SafeAreaView>
  )
}

function TopBarButton(props: {
  label: string
  disabled: boolean
  onPress: () => void
  children: ReactNode
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.iconButton,
        pressed && styles.iconButtonPressed,
        props.disabled && styles.disabled
      ]}
    >
      {props.children}
    </Pressable>
  )
}

// The top bar keeps MobileHomeTopBar's measures so the two tabs' headers line up.
const styles = themedStyleSheet(() => ({
  fill: { flex: 1, minWidth: 0, backgroundColor: colors.bgBase },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: spacing.lg + spacing.xs,
    paddingRight: spacing.sm,
    paddingVertical: spacing.xs
  },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: '700', letterSpacing: -0.4 },
  actions: { flexDirection: 'row' },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center'
  },
  iconButtonPressed: { backgroundColor: colors.bgRaised },
  disabled: { opacity: 0.4 },
  segments: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  list: { paddingTop: spacing.xs, paddingBottom: spacing.lg },
  // Like the desktop sidebar's section labels: quiet, above flat rows.
  dayHeading: {
    color: colors.textSecondary,
    fontSize: typography.metaSize + 1,
    fontWeight: '600',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xs
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg
  }
}))
