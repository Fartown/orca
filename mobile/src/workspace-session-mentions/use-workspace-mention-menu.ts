import type { MentionBots } from '../session/native-chat/composer/menus/use-mobile-native-chat-mention-bots'
import { rankNativeChatRoomMembers } from '../../../src/shared/native-chat/input/native-chat-room-mentions'
import { MENU_ROWS_PER_GROUP } from '../session/native-chat/composer/menus/mobile-native-chat-composer-menu'
import type { ComposerRoomMention } from '../session/native-chat/composer/menus/MobileNativeChatComposerMenu'
import { useCallback } from 'react'
import type { ComposerAutocomplete } from '../../../src/shared/native-chat/input/composer/native-chat-composer-autocomplete'
import { useMobileNativeChatMentionBotMenu } from '../session/native-chat/composer/menus/use-mobile-native-chat-mention-bot-menu'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { MobileMentions } from './use-mobile-mentions'
import { workspaceMentionRows, type WorkspaceMentionRow } from './mention-menu'

type Mention = Extract<ComposerAutocomplete, { mode: 'mention' }>

export function useWorkspaceMentionMenu(
  input: { workspaceMentions?: MobileMentions; mentionBots?: MentionBots; focusField: () => void },
  change: (s: string) => void,
  place: (n: number) => void
) {
  const { workspaceMentions: mentions, focusField: focus } = input
  const bots = useMobileNativeChatMentionBotMenu(input.mentionBots)
  const t = useMobileTranslation()
  const matches = useCallback(
    (query: string) =>
      !!bots.nameMatches?.(query) ||
      !!mentions?.candidates?.some((row) => row.title.toLowerCase().includes(query.toLowerCase())),
    [bots.nameMatches, mentions?.candidates]
  )
  const rows = useCallback(
    (
      mention: Mention,
      filePaths: readonly string[],
      roomMentions?: readonly ComposerRoomMention[]
    ) => {
      if (mention.fileOnly) {
        return filePaths
          .slice(0, MENU_ROWS_PER_GROUP)
          .map((path) => ({ kind: 'file' as const, id: `file:${path}`, path }))
      }
      if (roomMentions) {
        const members = new Map(roomMentions.map((mention) => [mention.name, mention]))
        return rankNativeChatRoomMembers([...members.values()], mention.query)
          .matches.slice(0, MENU_ROWS_PER_GROUP)
          .map(({ name }) => ({
            kind: 'member' as const,
            id: `member:${name}`,
            name,
            icon: members.get(name)?.icon
          }))
      }

      const existing = bots.listed(mention, filePaths)
      return existing[0]?.kind === 'bot-back'
        ? existing
        : [...existing, ...workspaceMentionRows(mentions, mention.query, t)]
    },
    [bots.listed, mentions, t]
  )
  const pick = (
    row: WorkspaceMentionRow,
    mention: Mention | null,
    value: string,
    cursor: number
  ) => {
    if (!row.candidate || !mention || !mentions) {
      return
    }
    const start = cursor - mention.query.length - 1
    mentions.select({
      title: row.candidate.title,
      target: { kind: 'send', recipientRef: row.candidate.recipientRef }
    })
    change(value.slice(0, start) + value.slice(cursor))
    place(start)
    focus()
  }
  return { bots, matches, rows, pick }
}
