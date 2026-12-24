import { Maximize2, X } from 'lucide-react-native'
import type { CSSProperties, ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { EdgeInsets } from 'react-native-safe-area-context'
import { pressedStyle, spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'

/** Of the bar in the document; the one over the whole screen is as tall as the app's own. */
export const PAGE_BAR_HEIGHT = 28

export const PAGE_DIALOG_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  boxSizing: 'border-box',
  inset: 0,
  width: '100%',
  height: '100%',
  maxWidth: 'none',
  maxHeight: 'none',
  margin: 0,
  border: 0,
  color: 'inherit',
  outline: 'none',
  overflow: 'hidden'
}

/** A dialog over the whole screen, whose content keeps clear of the phone's edges. */
export function wholeScreen(insets: EdgeInsets, backgroundColor: string): CSSProperties {
  const { top, right, bottom, left } = insets
  return {
    ...PAGE_DIALOG_STYLE,
    position: 'fixed',
    backgroundColor,
    padding: `${top}px ${right}px ${bottom}px ${left}px`
  }
}

/** What a page or a film is called, with the button that spreads it over the screen or closes it. */
export function MobilePageBar({
  title,
  full,
  label,
  onPress,
  children
}: {
  title: string
  full: boolean
  label: string
  onPress: () => void
  children?: ReactNode
}) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  return (
    <View style={[styles.bar, full && styles.fullBar]}>
      <Text style={[styles.title, full && styles.fullTitle]} numberOfLines={1}>
        {title}
      </Text>
      {children}
      <Pressable
        style={({ pressed }) => [full ? styles.close : styles.expand, pressed && pressedStyle]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        {full ? (
          <X size={20} color={colors.textSecondary} strokeWidth={2.2} />
        ) : (
          <Maximize2 size={13} color={colors.textSecondary} strokeWidth={2} />
        )}
      </Pressable>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: PAGE_BAR_HEIGHT,
    paddingLeft: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
    backgroundColor: colors.bgPanel
  },
  fullBar: { height: 44, paddingLeft: spacing.md, backgroundColor: colors.bgBase },
  title: { flex: 1, color: colors.textSecondary, fontSize: type.meta.fontSize },
  fullTitle: { color: colors.textPrimary, fontSize: type.body.fontSize, fontWeight: '600' },
  expand: { width: 36, height: PAGE_BAR_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }
}))
