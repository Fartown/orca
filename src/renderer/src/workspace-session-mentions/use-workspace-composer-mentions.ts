import { useTranslate } from '@/i18n/use-translate'
import { useNativeChatComposerCommandPicker } from '@/components/native-chat/composer/pickers/use-native-chat-composer-command-picker'
import { useNativeChatComposerMentions } from '@/components/native-chat/native-chat-composer-room'
import type { NativeChatComposerSendIntent } from '@/components/native-chat/composer/submit/native-chat-composer-send-intent'
import { useWorkspaceMentionHost, type MentionChat } from './mention-host'
import { useWorkspaceMail } from './use-workspace-mail'
import { useWorkspaceMenu, withWorkspaceMenu, workspaceMenuPick } from './workspace-menu'
import { newWorkspaceRecipient } from './recipient-document'

type PickerArgs = Parameters<typeof useNativeChatComposerCommandPicker>[0]
export function useWorkspaceComposerPicker(
  args: PickerArgs & {
    workspaceMentionChat?: MentionChat | boolean
    conversationScope: string
    notices: Parameters<typeof useNativeChatComposerMentions>[3]['notices']
  }
) {
  const t = useTranslate()
  const controls = useNativeChatComposerCommandPicker(args)
  const { picker } = controls
  const mentions = useNativeChatComposerMentions(args.room, args.draft, picker, {
    terminalTabId: args.terminalTabId,
    structuredWorktreeId: args.structuredTransport?.worktreeId,
    caret: args.caret,
    notices: args.notices
  })
  const transport = args.structuredTransport
  const chat =
    typeof args.workspaceMentionChat === 'boolean'
      ? transport && {
          visible: args.workspaceMentionChat && !transport.sessionPending,
          environmentId: transport.runtimeEnvironmentId,
          sessionId: transport.sessionId,
          worktreeId: transport.worktreeId,
          structured: true
        }
      : args.workspaceMentionChat
  const host = useWorkspaceMentionHost(chat, args.terminalTabId, args.draftScopeKey)
  const mail = useWorkspaceMail(
    host,
    args.conversationScope,
    args.editor.textareaRef,
    args.setNotice
  )
  const { autocomplete } = mentions
  const menu = useWorkspaceMenu(
    host,
    !mail.recipient &&
      mentions.activeIndex === null &&
      autocomplete.mode === 'mention' &&
      !autocomplete.fileOnly
      ? autocomplete.query
      : null
  )
  const mentionFiles = withWorkspaceMenu(mentions.mentionFiles, menu)
  return {
    ...controls,
    mentions: {
      ...mentions,
      hint:
        host?.state === 'ready' && !args.room && !args.disabled
          ? t(
              'workspaceMentions.placeholder',
              'Ask anything, @ for mentions, # for files, / for commands'
            )
          : mentions.hint,
      autocomplete:
        mail.recipient && autocomplete.mode === 'slash' ? { mode: 'none' as const } : autocomplete,
      mail,
      listed: withWorkspaceMenu(mentions.listed, menu),
      mentionFiles:
        mentionFiles.files.length === 0 && menu?.state === 'loading'
          ? { ...mentionFiles, loading: true }
          : mentionFiles,
      sendButton: mail.recipient
        ? { sendButtonDisabled: args.disabled || mail.sending, alternateSend: undefined }
        : {},
      chooseMention(value: string) {
        if (args.isComposing()) {
          return
        }
        const row = workspaceMenuPick(menu, value)
        if (row) {
          picker.completeMention(value, newWorkspaceRecipient(row.title, row.recipientRef))
        } else {
          mentions.chooseMention(value)
        }
      },
      handleKey(event: Parameters<typeof mentions.handleKey>[0], index: number) {
        if (
          mentionFiles.workspaceMenu?.candidates.length &&
          index >= mentions.mentionFiles.files.length
        ) {
          return false
        }
        return mentions.handleKey(event, index)
      },
      sender(
        send: (intent?: NativeChatComposerSendIntent) => void,
        attachments: { imageAttachments: readonly unknown[]; pastedTextSaving: boolean },
        goal: boolean
      ) {
        return (intent?: NativeChatComposerSendIntent) => {
          if (
            !mail.submit(
              args.disabled,
              attachments.imageAttachments.length > 0 || attachments.pastedTextSaving || goal
            )
          ) {
            send(intent)
          }
        }
      }
    }
  }
}
