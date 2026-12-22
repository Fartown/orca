import { useTranslate } from '@/i18n/use-translate'
import { useNativeChatComposerCommandPicker } from '@/components/native-chat/composer/pickers/use-native-chat-composer-command-picker'
import { useNativeChatComposerMentions } from '@/components/native-chat/native-chat-composer-room'
import { useWorkspaceMentionHost, type MentionChat } from './mention-host'
import { useWorkspaceMenu, workspaceMenuOptions, workspaceMenuPick } from './workspace-menu'
import { newWorkspaceRecipient } from './recipient-document'

// A separate @ token returns to the original file/member menu.
const mayMatchSessionName = (query: string) => !/(?:^|\s)@/.test(query)
type PickerArgs = Parameters<typeof useNativeChatComposerCommandPicker>[0]
export function useWorkspaceComposerPicker(
  args: PickerArgs & {
    workspaceMentionChat?: MentionChat | boolean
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
  const trigger =
    picker.autocomplete.mode === 'mention' && picker.autocomplete.sessionOnly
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
      autocomplete,
      listed: options ?? mentions.listed,
      mentionFiles: options ?? mentions.mentionFiles,
      chooseMention(value: string) {
        if (args.isComposing()) {
          return
        }
        if (menu && trigger) {
          const row = workspaceMenuPick(menu, value)
          const picked = row && newWorkspaceRecipient(row.title, row.sessionId)
          if (picked) {
            picker.completeMention(value, picked, args.caret - trigger.query.length - 1)
          }
        } else {
          mentions.chooseMention(value)
        }
      },
      handleKey(event: Parameters<typeof mentions.handleKey>[0], index: number) {
        return !menu && mentions.handleKey(event, index)
      }
    }
  }
}
