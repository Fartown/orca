import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MobileHomeScreenContent } from '../home/MobileHomeScreen'
import { useMobileHomeData } from '../home/use-mobile-home-data'
import { colors } from '../theme/mobile-theme'
import { themedStyleSheet } from '../theme/themed-styles'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'
import { MobileWorkTabBar } from './MobileWorkTabBar'
import { WorkSessionsTab } from './sessions/WorkSessionsTab'
import { WorkTasksTab } from './tasks/WorkTasksTab'
import {
  DEFAULT_WORK_TAB,
  WORK_TAB_ORDER,
  showsWorkTabs,
  withVisitedTab,
  type WorkTabId
} from './work-tabs-state'

/**
 * The phone's root screen: Sessions, Tasks and Projects (the home as it was). The tabs are this
 * screen's own state, not routes, so every `'/'` navigation still lands here. One home data read
 * feeds all three: the paired desktops, their clients and connection states.
 */
export function MobileWorkTabsScreen() {
  useMobileColorScheme()
  const data = useMobileHomeData()
  const insets = useSafeAreaInsets()
  const [active, setActive] = useState<WorkTabId>(DEFAULT_WORK_TAB)
  const [visited, setVisited] = useState<ReadonlySet<WorkTabId>>(() => new Set([DEFAULT_WORK_TAB]))
  const [attention, setAttention] = useState(0)
  const [tasksReselect, setTasksReselect] = useState(0)
  // Covered by a host or session screen: the lists stop their live reads.
  const [focused, setFocused] = useState(true)
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, [])
  )
  const onAttentionCount = useCallback((count: number) => setAttention(count), [])

  if (!showsWorkTabs({ loaded: data.hostCatalogLoaded, hostCount: data.hostCatalog.length })) {
    return <MobileHomeScreenContent data={data} />
  }

  const select = (tab: WorkTabId) => {
    setActive(tab)
    setVisited((previous) => withVisitedTab(previous, tab))
  }
  const render = (tab: WorkTabId) => {
    switch (tab) {
      case 'sessions':
        return (
          <WorkSessionsTab
            data={data}
            inView={focused && active === 'sessions'}
            onAttentionCount={onAttentionCount}
          />
        )
      case 'tasks':
        return <WorkTasksTab data={data} active={active === 'tasks'} reselect={tasksReselect} />
      case 'projects':
        return <MobileHomeScreenContent data={data} embeddedInTabs />
    }
  }
  return (
    <View style={styles.root}>
      <View style={styles.pages}>
        {WORK_TAB_ORDER.filter((tab) => visited.has(tab)).map((tab) => (
          <View key={tab} style={[styles.page, tab !== active && styles.hidden]}>
            {render(tab)}
          </View>
        ))}
      </View>
      <MobileWorkTabBar
        active={active}
        bottomInset={insets.bottom}
        attentionCount={attention}
        onSelect={select}
        onReselect={(tab) => {
          if (tab === 'tasks') {
            setTasksReselect((count) => count + 1)
          }
        }}
      />
    </View>
  )
}

const styles = themedStyleSheet(() => ({
  root: { flex: 1, backgroundColor: colors.bgBase },
  pages: { flex: 1 },
  page: { flex: 1 },
  hidden: { display: 'none' }
}))
