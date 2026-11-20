import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { HostProtocolGate } from '../../components/HostProtocolGate'
import { PickerModal } from '../../components/PickerModal'
import { useConnectedHostPicker } from '../../components/use-connected-host-picker'
import type { MobileHomeData } from '../../home/MobileHomeScreen'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { localTasksCopy } from '../../local-tasks/local-tasks-copy'
import { localTaskStyles } from '../../local-tasks/local-tasks-styles'
import { MobileWebShellScreen } from '../../mobile-web-shell/MobileWebShellScreen'
import { PageRouteUnavailableScreen } from '../../mobile-web-shell/PageRouteUnavailableScreen'
import { shellScreenRoute, shellScreenRouteKey } from '../../mobile-web-shell/shell-screen-route'
import { colors } from '../../theme/mobile-theme'
import { themedStyleSheet } from '../../theme/themed-styles'
import { useMobileColorScheme } from '../../theme/use-mobile-color-scheme'
import { pickWorkTasksHost } from './work-tasks-host'

const TASKS_HOST_STORAGE_KEY = 'orca.mobileWorkTabs.tasksHostId'

/**
 * The local task library page, as the paired desktop serves it, inside the Tasks tab. One desktop
 * at a time: the only connected one, else the one picked last, else the home's picker asks.
 * Tapping the active Tasks tab again asks anew.
 */
export function WorkTasksTab(props: {
  data: MobileHomeData
  active: boolean
  /** Bumped when the active Tasks tab is tapped again. */
  reselect: number
}) {
  const t = useMobileTranslation()
  useMobileColorScheme()
  const { connectedHosts } = props.data
  const picker = useConnectedHostPicker(connectedHosts)
  const [remembered, setRemembered] = useState<string | null | undefined>(undefined)
  const [hostId, setHostId] = useState<string | null>(null)
  const asked = useRef(0)

  useEffect(() => {
    void AsyncStorage.getItem(TASKS_HOST_STORAGE_KEY)
      .catch(() => null)
      .then((value) => setRemembered(value))
  }, [])

  const choose = (next: string) => {
    setHostId(next)
    setRemembered(next)
    void AsyncStorage.setItem(TASKS_HOST_STORAGE_KEY, next).catch(() => {})
  }

  const connectedIds = connectedHosts.map((host) => host.id)
  const settled = pickWorkTasksHost({ current: hostId, remembered, connectedIds })
  useEffect(() => {
    if (!props.active || remembered === undefined) {
      return
    }
    if (settled.kind === 'use' && settled.hostId !== hostId) {
      setHostId(settled.hostId)
    } else if (settled.kind === 'ask' && asked.current === 0) {
      asked.current += 1
      picker.pickHost(choose)
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- picker/choose are fresh closures each render; the decision is keyed by its inputs.
  }, [props.active, remembered, settled.kind, settled.kind === 'use' ? settled.hostId : null])

  useEffect(() => {
    if (props.reselect > 0 && connectedHosts.length > 1) {
      picker.pickHost(choose)
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only a new reselect tap asks.
  }, [props.reselect])

  const copy = localTasksCopy()
  const route = hostId
    ? shellScreenRoute({
        pathname: `/h/${encodeURIComponent(hostId)}/local-tasks`,
        params: { embedded: 'tab' }
      })
    : null
  return (
    <SafeAreaView style={styles.fill} edges={['top']}>
      {hostId === null ? (
        <View style={localTaskStyles.centered}>
          <Text style={localTaskStyles.centeredText}>
            {connectedHosts.length === 0
              ? t('workTabs.tasks.connectFirst', 'Connect a desktop to see its tasks.')
              : copy.pickHostTitle}
          </Text>
        </View>
      ) : route === null ? (
        <PageRouteUnavailableScreen hostId={hostId} />
      ) : (
        // Recreate the host gate the /h layout supplies, as the new-workspace overlay does over Home.
        <HostProtocolGate hostId={hostId} transparentWhilePending>
          <MobileWebShellScreen
            key={shellScreenRouteKey(route)}
            hostId={hostId}
            route={route}
            inactive={!props.active}
          />
        </HostProtocolGate>
      )}
      <PickerModal title={copy.pickHostTitle} {...picker.pickerProps} />
    </SafeAreaView>
  )
}

const styles = themedStyleSheet(() => ({
  fill: { flex: 1, backgroundColor: colors.bgBase }
}))
