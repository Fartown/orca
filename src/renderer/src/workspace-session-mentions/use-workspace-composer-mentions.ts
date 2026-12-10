import { isStructuredAgentSessionHostCommand } from '../../../shared/agent-session/view/structured-agent-session-composer'
import { useTranslate } from '@/i18n/use-translate'
import { useNativeChatComposerCommandPicker } from '@/components/native-chat/composer/pickers/use-native-chat-composer-command-picker'
import { useNativeChatComposerMentions } from '@/components/native-chat/native-chat-composer-room'
import type { NativeChatComposerSendIntent } from '@/components/native-chat/composer/submit/native-chat-composer-send-intent'
import { useWorkspaceMentionHost, type MentionChat } from './mention-host'
import { useWorkspaceMail } from './use-workspace-mail'
import { useWorkspaceMenu, workspaceMenuOptions, workspaceMenuPick } from './workspace-menu'
import { newWorkspaceRecipient } from './recipient-document'

// A separate @ token returns to the original file/member menu.
const mayMatchSessionName = (query: string) => !/(?:^|\s)@/.test(query)
type PickerArgs = Parameters<typeof useNativeChatComposerCommandPicker>[0]
export function useWorkspaceComposerPicker(
  args: PickerArgs & {
    workspaceMentionChat?: MentionChat | boolean
    conversationScope: string
    notices: Parameters<typeof useNativeChatComposerMentions>[3]['notices']
  }
) {
  const t = useTranslate()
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
  const controls = useNativeChatComposerCommandPicker({
    ...args,
    workspaceSessionNameMatches: host ? mayMatchSessionName : undefined
  })
  const { picker } = controls
  const mentions = useNativeChatComposerMentions(args.room, args.draft, picker, {
    terminalTabId: args.terminalTabId,
    structuredWorktreeId: args.structuredTransport?.worktreeId,
    caret: args.caret,
    notices: args.notices
  })
  const mail = useWorkspaceMail(
    host,
    args.conversationScope,
    args.editor.textareaRef,
    args.setNotice,
    (body) =>
      controls.orcaCommands.matchesDraft(body) ||
      (transport &&
        isStructuredAgentSessionHostCommand(
          body,
          transport.threadGoal !== undefined,
          args.agent,
          transport.optionSnapshot,
          transport.mcpPanel !== undefined
        ))
        ? 'command'
        : picker.classifySend(body)
  )
  const trigger =
    picker.autocomplete.mode === 'mention' && picker.autocomplete.sessionOnly && !mail.recipient
      ? picker.autocomplete
      : null
  const directory = useWorkspaceMenu(host, trigger?.query ?? null)
  const menu =
    directory &&
    trigger &&
    /\s/.test(trigger.query) &&
    directory.state === 'ready' &&
    !directory.candidates.length
      ? undefined
      : directory
  const options = menu ? workspaceMenuOptions(menu) : null
  const autocomplete = menu && trigger ? trigger : mentions.autocomplete
  return {
    ...controls,
    mentions: {
      ...mentions,
      hint:
        host?.state === 'ready' && !args.room && !args.disabled
          ? t(
              'workspaceMentions.placeholder',
              'Ask anything, @ for files or bots, # for sessions, / for commands'
            )
          : mentions.hint,
      autocomplete:
        mail.recipient && autocomplete.mode === 'slash' ? { mode: 'none' as const } : autocomplete,
      mail,
      listed: options ?? mentions.listed,
      mentionFiles: options ?? mentions.mentionFiles,
      sendButton: mail.recipient
        ? { sendButtonDisabled: args.disabled || mail.sending, alternateSend: undefined }
        : {},
      chooseMention(value: string) {
        if (args.isComposing()) {
          return
        }
        if (menu && trigger) {
          const row = workspaceMenuPick(menu, value)
          if (row) {
            picker.completeMention(
              value,
              newWorkspaceRecipient(row.title, row.recipientRef),
              args.caret - trigger.query.length - 1
            )
          }
        } else {
          mentions.chooseMention(value)
        }
      },
      handleKey(event: Parameters<typeof mentions.handleKey>[0], index: number) {
        return !menu && mentions.handleKey(event, index)
      },
      /** Enter's submission, where mail to a picked recipient takes the draft before the chat does. */
      submission<S extends { send: (intent?: NativeChatComposerSendIntent) => void }>(
        base: S,
        attachments: { imageAttachments: readonly unknown[]; pastedTextSaving: boolean },
        goalActive: boolean
      ): S & { goalActive: boolean } {
        return {
          ...base,
          goalActive,
          send: (intent?: NativeChatComposerSendIntent) => {
            if (
              !mail.submit(
                args.disabled,
                attachments.imageAttachments.length > 0 ||
                  attachments.pastedTextSaving ||
                  goalActive
              )
            ) {
              base.send(intent)
            }
          }
        }
      }
    }
  }
}
