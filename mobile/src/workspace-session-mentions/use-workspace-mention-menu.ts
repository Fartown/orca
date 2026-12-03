import type { MentionBots } from '../session/native-chat/composer/menus/use-mobile-native-chat-mention-bots'
import { rankNativeChatRoomMembers } from '../../../src/shared/native-chat/input/native-chat-room-mentions'
import { MENU_ROWS_PER_GROUP } from '../session/native-chat/composer/menus/mobile-native-chat-composer-menu'
import type { ComposerRoomMention } from '../session/native-chat/composer/menus/MobileNativeChatComposerMenu'
import { useCallback, useEffect } from 'react'
import type { ComposerAutocomplete } from '../../../src/shared/native-chat/input/composer/native-chat-composer-autocomplete'
import { useMobileNativeChatMentionBotMenu } from '../session/native-chat/composer/menus/use-mobile-native-chat-mention-bot-menu'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { MobileMentions } from './use-mobile-mentions'
import { workspaceMentionRows, type WorkspaceMentionRow } from './mention-menu'

import { useMentionFileQuery, type MentionFileSearch } from './use-mention-file-query'

type Mention = Extract<ComposerAutocomplete, { mode: 'mention' }>

export function useWorkspaceMentionMenu(
  input: { workspaceMentions?: MobileMentions; mentionBots?: MentionBots; focusField: () => void },
  change: (s: string) => void,
  place: (n: number) => void
) {
  const { workspaceMentions: mentions, focusField: focus } = input
  const bots = useMobileNativeChatMentionBotMenu(input.mentionBots)
  const t = useMobileTranslation()
  const sessionNameMatches = useCallback(
    (query: string) =>
      (mentions?.directoryPending === true && !/(?:^|\s)@/.test(query)) ||
      !!mentions?.candidates?.some((row) => row.title.toLowerCase().includes(query.toLowerCase())),
    [mentions?.candidates, mentions?.directoryPending]
  )
  const rows = useCallback(
    (
      mention: Mention,
      filePaths: readonly string[],
      roomMentions?: readonly ComposerRoomMention[]
    ) => {
      if (mention.sessionOnly) {
        return workspaceMentionRows(mentions, mention.query, t)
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

      return bots.listed(mention, filePaths)
    },
    [bots.listed, mentions, t]
  )
  const pick = (
    row: WorkspaceMentionRow,
    mention: Mention | null,
    value: string,
    cursor: number
  ) => {
    if (!row.candidate || !mention?.sessionOnly || !mentions) {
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
  return { bots, sessionNameMatches, rows, pick }
}

export function useMentionSearchPending(
  mention: Mention | null,
  inRoom: boolean,
  input: {
    mentionBots?: MentionBots
    workspaceMentions?: MobileMentions
    onNeedFiles?: MentionFileSearch
  },
  bots: ReturnType<typeof useMobileNativeChatMentionBotMenu>
) {
  const original = mention?.sessionOnly ? null : mention
  bots.follow(original)
  const openBots = input.mentionBots?.opened
  const openSessions = input.workspaceMentions?.opened
  const botsOpen = !!original && !inRoom
  const sessionsOpen = mention?.sessionOnly === true
  useEffect(() => openBots?.(botsOpen), [openBots, botsOpen])
  useEffect(() => openSessions?.(sessionsOpen), [openSessions, sessionsOpen])
  return useMentionFileQuery(
    original && !inRoom ? bots.fileQuery(original) : null,
    input.onNeedFiles
  )
}
