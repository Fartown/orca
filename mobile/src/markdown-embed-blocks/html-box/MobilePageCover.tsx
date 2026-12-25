import type { CSSProperties } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'

/** Stands in the place of a page that is on its way, or that ended, and then a tap starts it again. */
export function MobilePageCover({
  state,
  onPress
}: {
  state: 'stopped' | 'starting' | 'failed' | 'left'
  onPress: () => void
}) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const ending =
    state === 'failed'
      ? t('markdownEmbedBlocks.notStarted', 'The page didn’t start. Tap to try again.')
      : state === 'left'
        ? t('markdownEmbedBlocks.pageLeft', 'This page went to another address. Tap to reload.')
        : null
  return (
    <Pressable style={styles.cover} disabled={ending === null} onPress={onPress}>
      {/* A page can be far taller than the screen: its middle may be out of sight. */}
      <div style={IN_SIGHT_STYLE}>
        {ending ? (
          <Text style={styles.coverText}>{ending}</Text>
        ) : (
          <ActivityIndicator size="small" color={colors.textMuted} />
        )}
      </div>
    </Pressable>
  )
}

/** Never taller than what scrolls: Chromium 126 lets go of a sticky box that has no room between its edges. */
const IN_SIGHT_STYLE: CSSProperties = {
  position: 'sticky',
  top: 0,
  bottom: 0,
  display: 'flex',
  alignItems: 'center',
  height: 'min(100%, 40vh)'
}

const stylesSheet = themedStyleSheet((colors) => ({
  cover: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgRaised
  },
  coverText: {
    padding: spacing.md,
    color: colors.textSecondary,
    fontSize: type.body.fontSize,
    textAlign: 'center'
  }
}))
