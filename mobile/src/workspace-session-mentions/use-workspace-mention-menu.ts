import type { MentionBots } from '../session/native-chat/composer/menus/use-mobile-native-chat-mention-bots'
import {
  fileOnlyMentionRows,
  roomMentionRows
} from '../session/native-chat/composer/menus/mobile-native-chat-composer-menu'
import type {
  ComposerMenuRow,
  ComposerRoomMention
} from '../session/native-chat/composer/menus/MobileNativeChatComposerMenu'
import { sessionReferenceToken } from '../../../src/shared/workspace-session-mentions/session-reference-token'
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
      fileOnly: boolean,
      roomMentions?: readonly ComposerRoomMention[]
    ): ComposerMenuRow[] => {
      if (mention.sessionOnly) {
        return workspaceMentionRows(mentions, mention.query, t)
      }
      if (roomMentions) {
        return roomMentionRows(roomMentions, mention.query)
      }
      return fileOnly ? fileOnlyMentionRows(filePaths) : bots.listed(mention, filePaths)
    },
    [bots.listed, mentions, t]
  )
  const pick = (
    row: WorkspaceMentionRow,
    mention: Mention | null,
    value: string,
    cursor: number
  ) => {
    const token =
      row.candidate && sessionReferenceToken(row.candidate.title, row.candidate.sessionId)
    if (!token || !mention?.sessionOnly) {
      return
    }
    const start = cursor - mention.query.length - 1
    const before = `${value.slice(0, start)}${token} `
    change(before + value.slice(cursor))
    place(before.length)
    focus()
  }
  return { bots, sessionNameMatches, rows, pick }
}

/** Follows the open mention: opens the lists it reads, and asks for the files of an `@` query. */
export function useMentionSearch(
  mention: Mention | null,
  beforeCaret: string,
  input: {
    roomMentions?: readonly ComposerRoomMention[]
    mentionBots?: MentionBots
    workspaceMentions?: MobileMentions
    onNeedFiles?: MentionFileSearch
  },
  bots: ReturnType<typeof useMobileNativeChatMentionBotMenu>
): { waitingForFiles: boolean; isFileOnlyMention: boolean } {
  const original = mention?.sessionOnly ? null : mention
  const { follow } = bots
  useEffect(() => follow(original, beforeCaret), [follow, original, beforeCaret])
  const isFileOnlyMention = bots.isFileOnlyMention(original)
  const drillOpen = original !== null && !isFileOnlyMention && bots.isDrillOpen(original)
  const openBots = input.mentionBots?.opened
  const openSessions = input.workspaceMentions?.opened
  const inRoom = input.roomMentions !== undefined
  const botsOpen = original !== null && !inRoom && !isFileOnlyMention && !drillOpen
  const sessionsOpen = mention?.sessionOnly === true
  useEffect(() => openBots?.(botsOpen), [openBots, botsOpen])
  useEffect(() => openSessions?.(sessionsOpen), [openSessions, sessionsOpen])
  const waitingForFiles = useMentionFileQuery(
    original && !inRoom ? bots.fileQuery(original, isFileOnlyMention) : null,
    input.onNeedFiles
  )
  return { waitingForFiles, isFileOnlyMention }
}
