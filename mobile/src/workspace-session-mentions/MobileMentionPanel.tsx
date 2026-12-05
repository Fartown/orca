import { ComposerSendButton } from '../components/composer-input/ComposerSendButton'
import type { Translate } from '../i18n/mobile-i18n'
import type { MobileMentionDraft } from './mention-draft'
import { useState, type RefObject } from 'react'
import { Pressable, ScrollView, Text, View, type TextInputInstance } from 'react-native'
import { Hash } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { MobileNativeChatComposerModeChip } from '../session/native-chat/composer/commands/MobileNativeChatComposerModeChip'
import { spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import type { MobileMentions } from './use-mobile-mentions'

export function MobileMentionPanel({
  mentions,
  fieldRef
}: {
  mentions: MobileMentions
  fieldRef: RefObject<TextInputInstance | null>
}) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const [expanded, setExpanded] = useState(false)
  const { messages, draft } = mentions
  const repliedIds = new Set(
    messages.filter((row) => row.direction === 'incoming').map((row) => row.replyTo)
  )
  const newest = messages?.at(-1)
  return (
    <>
      {newest && messages ? (
        <View style={styles.section}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setExpanded(!expanded)}
          >
            <Text style={styles.action}>
              {t('workspaceMentions.mail', 'Session messages ({{count}})', {
                count: messages.length
              })}
            </Text>
          </Pressable>
          <ScrollView keyboardShouldPersistTaps="handled" style={styles.history}>
            {expanded && mentions.nextBefore && (
              <Pressable
                accessibilityRole="button"
                disabled={mentions.loadingEarlier}
                onPress={mentions.loadEarlier}
              >
                <Text style={styles.action}>
                  {t('bots.groups.loadEarlierMessages', 'Load earlier messages')}
                </Text>
              </Pressable>
            )}
            {(expanded ? messages : [newest]).map((row) => {
              const incoming = row.direction === 'incoming'
              return (
                <View key={row.messageId} style={styles.record}>
                  <Text style={styles.caption}>
                    {incoming
                      ? t('workspaceMentions.from', 'From {{name}}', { name: row.peerTitle })
                      : t('workspaceMentions.to', 'To {{name}}', { name: row.peerTitle })}
                    {!incoming && (
                      <>
                        {' · '}
                        {repliedIds.has(row.messageId)
                          ? t('workspaceMentions.replied', 'Replied')
                          : t('workspaceMentions.stored', 'In recipient’s inbox')}
                      </>
                    )}
                  </Text>
                  <Text selectable style={styles.body} numberOfLines={expanded ? undefined : 2}>
                    {row.body}
                  </Text>
                  {incoming && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        mentions.select({
                          title: row.peerTitle,
                          target: { kind: 'reply', messageId: row.messageId }
                        })
                        fieldRef.current?.focus()
                      }}
                    >
                      <Text style={styles.action}>
                        {t('workspaceMentions.reply', 'Reply to {{name}}', { name: row.peerTitle })}
                      </Text>
                    </Pressable>
                  )}
                </View>
              )
            })}
          </ScrollView>
        </View>
      ) : null}
      {draft && (
        <View style={styles.chip}>
          <MobileNativeChatComposerModeChip
            icon={Hash}
            label={t('workspaceMentions.sendTo', 'Send to {{name}}', { name: draft.title })}
            exitLabel={t('workspaceMentions.remove', 'Remove recipient {{name}}', {
              name: draft.title
            })}
            testID="workspace-mention-recipient"
            onExit={() => mentions.select()}
          />
          {draft.previousDelivered && !draft.pending && (
            <Text accessibilityRole="alert" style={styles.caption}>
              {t(
                'workspaceMentions.pendingEdit',
                'Your previous message was delivered. Sending this draft will send a new message.'
              )}
            </Text>
          )}
          {draft.pending && (
            <Pressable accessibilityRole="button" onPress={mentions.check}>
              <Text style={styles.caption}>
                {t('workspaceMentions.pending', 'Delivery awaiting confirmation')}
              </Text>
            </Pressable>
          )}
        </View>
      )}
      {mentions.error && (
        <Text accessibilityRole="alert" style={styles.caption}>
          {mentions.error}
        </Text>
      )}
    </>
  )
}
const stylesSheet = themedStyleSheet((colors) => ({
  section: { paddingHorizontal: spacing.md, gap: spacing.xs },
  history: { maxHeight: 144 },
  record: { gap: spacing.xs, paddingVertical: spacing.xs },
  chip: { alignItems: 'flex-start', gap: spacing.xs, paddingVertical: spacing.xs },
  caption: { color: colors.textSecondary, fontSize: typography.metaSize },
  body: { color: colors.textPrimary, fontSize: typography.bodySize },
  action: { color: colors.accentBlue, fontSize: typography.bodySize }
}))

export function mentionSendButton(
  draft: MobileMentionDraft,
  t: Translate,
  canSend: boolean,
  sending: boolean,
  send: () => Promise<void>
) {
  return (
    <ComposerSendButton
      label={
        draft.previousDelivered && !draft.pending
          ? t('workspaceMentions.sendAnother', 'Send a new message to {{name}}', {
              name: draft.title
            })
          : t('workspaceMentions.sendTo', 'Send to {{name}}', { name: draft.title })
      }
      canSend={canSend}
      sending={sending}
      onPress={() => void send()}
    />
  )
}
