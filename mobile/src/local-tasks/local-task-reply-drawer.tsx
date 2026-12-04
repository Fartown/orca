import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { Platform, Pressable, Text, TextInput, View } from 'react-native'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { TEXT_INPUT_FONT_SIZE } from '../platform/text-input/text-input-font-size'
import { radii, spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { localTasksCopy } from './local-tasks-copy'

/**
 * The reply box of one "Needs you" item. The draft is the caller's, so closing keeps it; out of
 * contact the box is disabled, says it is reconnecting as the phone's chat composer does, and says
 * above it why Send is off.
 */
export function LocalTaskReplyDrawer(props: {
  visible: boolean
  title: string
  message?: string
  draft: string
  connected: boolean
  /** A send under way: Send stays off so one tap sends once. */
  sending?: boolean
  /** The library's Orca, named in the out-of-contact line. */
  hostLabel: string
  onChangeDraft: (draft: string) => void
  onSend: (text: string) => void
  onClose: () => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const copy = localTasksCopy(t)
  const text = props.draft.trim()
  const canSend = props.connected && text.length > 0 && props.sending !== true
  return (
    <BottomDrawer visible={props.visible} onClose={props.onClose}>
      <View style={styles.header}>
        <Text style={styles.title}>{props.title}</Text>
        {props.message ? <Text style={styles.message}>{props.message}</Text> : null}
        {props.connected ? null : (
          <Text style={styles.offline} testID="local-task-reply-offline">
            {copy.work.replyDisconnected(props.hostLabel)}
          </Text>
        )}
      </View>
      <TextInput
        testID="local-task-reply-input"
        style={[styles.input, !props.connected && styles.disabled]}
        value={props.draft}
        onChangeText={props.onChangeDraft}
        editable={props.connected && props.sending !== true}
        multiline
        autoFocus
        placeholder={props.connected ? copy.work.replyPlaceholder : copy.work.replyReconnecting}
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.accentBlue}
      />
      <View style={styles.actions}>
        <Pressable
          style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}
          onPress={props.onClose}
          accessibilityRole="button"
        >
          <Text style={styles.cancelText}>{copy.cancel}</Text>
        </Pressable>
        <Pressable
          testID="local-task-reply-send"
          style={({ pressed }) => [
            styles.sendButton,
            pressed && styles.pressed,
            !canSend && styles.disabled
          ]}
          disabled={!canSend}
          onPress={() => props.onSend(text)}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSend }}
        >
          <Text style={styles.sendText}>
            {props.sending ? copy.work.replyStates.sending : copy.send}
          </Text>
        </Pressable>
      </View>
    </BottomDrawer>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  header: { paddingHorizontal: spacing.xs, paddingBottom: spacing.sm },
  title: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  message: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  offline: { fontSize: 13, color: colors.statusAmber, marginTop: spacing.xs },
  input: {
    backgroundColor: colors.bgRaised,
    color: colors.textPrimary,
    borderRadius: radii.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: Platform.OS === 'ios' ? spacing.sm + 2 : spacing.sm,
    fontSize: TEXT_INPUT_FONT_SIZE,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    minHeight: 72,
    textAlignVertical: 'top'
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.md
  },
  cancelButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.control
  },
  sendButton: {
    backgroundColor: colors.textPrimary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.control
  },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
  cancelText: {
    color: colors.textSecondary,
    fontSize: typography.bodySize,
    fontWeight: '500'
  },
  sendText: { color: colors.bgBase, fontSize: typography.bodySize, fontWeight: '600' }
}))
