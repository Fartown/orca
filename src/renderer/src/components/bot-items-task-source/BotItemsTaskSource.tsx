import React, { useEffect, useMemo, useState } from 'react'
import { ListChecks } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useBots } from '@/lib/bot-catalog'
import { useNow } from '@/lib/window-activity/use-now'
import { BOT_ITEM_GROUP_IDS, type BotItemFilter } from '../../../../shared/bots/bot-item-groups'
import type { BotItem } from '../../../../shared/bots/items/bot-items'
import { botItemWalkReturnRow } from '../../../../shared/bots/items/bot-item-walk'
import { renderBotGroupItemsAllClear } from '../bots/items/BotItemsAllClear'
import { BotItemsFilterButton } from '../bots/items/BotItemsFilter'
import { BotItemsList } from '../bots/items/BotItemsList'
import { BotItemsLoading } from '../bots/items/BotItemsLoading'
import { BotItemPane } from '../bots/items/BotItemPane'
import { BotItemsReadFailed } from '../bots/items/BotItemsReadFailed'
import {
  BotGroupFacePicturesContext,
  useBotGroupFacePictures
} from '../bots/items/bot-group-face-pictures'
import { useBotItemBackFocus } from '../bots/items/use-bot-item-back-focus'
import { useBotItemWalk } from '../bots/items/use-bot-item-walk'
import { useBotGroupItems } from '../bots/groups/use-bot-group-items'

const FOLD_KEY = 'task-page'
const CLEARED: BotItemFilter = { chatIds: null, botIds: null, needsYou: false }

function chatName(chat: BotItem['chat'], t: Translate): string {
  return chat.kind === 'home'
    ? t('bots.items.homeChat', 'Home Chat')
    : (chat.title ?? t('bots.items.chatFallback', 'Chat'))
}

/**
 * Every bot's items in one list on the task page. The reads, list, filter and item pane are the
 * bot panel's own, so a host out of contact is not read here either.
 */
export function BotItemsTaskSource(): React.JSX.Element {
  const t = useTranslate()
  const bots = useBots()
  const [botIds, setBotIds] = useState<readonly string[] | null>(null)
  const [needsYou, setNeedsYou] = useState(false)
  const filter: BotItemFilter = useMemo(() => {
    const shown = botIds?.filter((id) => bots.some((bot) => bot.id === id)) ?? []
    return { chatIds: null, botIds: shown.length > 0 ? shown : null, needsYou }
  }, [botIds, bots, needsYou])
  const [returnTo, setReturnTo] = useState<string | null>(null)
  const setFilter = (next: BotItemFilter): void => {
    setReturnTo(null)
    setBotIds(next.botIds)
    setNeedsYou(next.needsYou)
  }
  const clock = useNow(60_000)
  const merged = useBotGroupItems(bots, filter, clock)
  const facePictures = useBotGroupFacePictures()
  useEffect(() => facePictures.retain(bots), [facePictures, bots])
  // An item reopens after a remount, not after a restart: nothing here settles a cold restore.
  const walk = useBotItemWalk(merged.list, FOLD_KEY, { skipColdRestore: true })
  const scroll = React.useRef<HTMLDivElement | null>(null)
  const openBot = walk.uid ? merged.botOfUid(walk.uid) : null
  useBotItemBackFocus(openBot !== null, scroll)
  const back = (): void => {
    facePictures.retryFailed()
    const left = walk.close()
    const listed = BOT_ITEM_GROUP_IDS.flatMap((id) =>
      merged.list.groups[id].map((item) => item.uid)
    )
    setReturnTo(left ? botItemWalkReturnRow(left.walk, left.uid, listed) : null)
  }
  const filteredBots = bots.filter((bot) => filter.botIds?.includes(bot.id))
  const named = [
    ...(filteredBots.length > 0 ? [filteredBots.map((bot) => bot.name).join(', ')] : []),
    ...(filter.needsYou ? [t('bots.items.filter.needsYou', 'Needs you only')] : [])
  ].join(' · ')
  const asking = merged.needs.length + merged.stoppedForSignIn.length > 0
  const rows = merged.shown.length > 0 || asking
  const allClear =
    merged.ready &&
    rows &&
    !named &&
    !asking &&
    !merged.offline &&
    merged.list.groups.needs_you.length + merged.list.groups.working.length === 0
  const empty = (title: string, clear = false): React.ReactNode => (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-xs text-muted-foreground">
      <ListChecks className="size-5" />
      <b className="text-[13px] font-medium text-foreground">{title}</b>
      {clear ? (
        <Button variant="outline" size="xs" onClick={() => setFilter(CLEARED)}>
          {t('bots.items.filter.clearAll', 'Clear filters')}
        </Button>
      ) : null}
    </div>
  )
  const note = (): React.ReactNode => {
    if (bots.length === 0) {
      return empty(t('botItemsTaskSource.noBots', 'No bots yet. Items a bot tracks show here.'))
    }
    if (merged.failedRetry && !merged.ready) {
      return <BotItemsReadFailed onRetry={merged.failedRetry} />
    }
    if (!merged.ready) {
      return rows ? null : <BotItemsLoading />
    }
    if (rows) {
      return null
    }
    return named
      ? empty(
          filter.needsYou
            ? t('bots.items.empty.needsYou', 'Nothing needs you.')
            : t('bots.items.empty.filtered', 'No items match.'),
          true
        )
      : empty(t('botItemsTaskSource.empty', 'No items yet'))
  }
  // The readers stay mounted across list and item: the item's walk and bot come from them.
  return (
    <BotGroupFacePicturesContext.Provider value={facePictures}>
      {merged.readers}
      {/* One column for list and item, on the page header's left edge. */}
      <div className="flex min-h-0 w-full max-w-4xl flex-1 flex-col">
        {walk.uid && openBot ? (
          <BotItemPane
            bot={openBot}
            uid={walk.uid}
            listed={merged.shown.find((item) => item.uid === walk.uid)}
            walk={walk}
            offline={merged.offline}
            onBack={back}
            named
          />
        ) : (
          <div
            ref={scroll}
            data-bot-items-scroller=""
            data-bot-items-task-source=""
            tabIndex={-1}
            className="@container scrollbar-sleek flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-3 outline-none"
          >
            {bots.length > 0 ? (
              <div className="flex items-center justify-end">
                <BotItemsFilterButton
                  items={merged.shown}
                  filter={filter}
                  onFilter={setFilter}
                  group={{
                    bots: bots.map((bot) => ({ bot, count: merged.openCounts.get(bot.id) ?? 0 })),
                    onClear: () => setFilter(CLEARED),
                    named: named || null
                  }}
                />
              </div>
            ) : null}
            <fieldset disabled={merged.offline} className="contents">
              {merged.ready && merged.failedRetry ? (
                <BotItemsReadFailed stale onRetry={merged.failedRetry} />
              ) : null}
              <BotItemsList
                allClear={allClear ? renderBotGroupItemsAllClear(bots) : null}
                bot={{
                  foldKey: FOLD_KEY,
                  botOf: merged.botOf,
                  seenOf: merged.seenOf,
                  needBot: merged.needBot,
                  // Every row names its bot and chat: the page is about no one of either.
                  placeOf: (item: BotItem) =>
                    `${merged.botOf(item).name} · ${chatName(item.chat, t)}`,
                  placed: () => true
                }}
                groups={merged.list.groups}
                seenEventId=""
                closedTotal={merged.list.closedTotal}
                onMoreClosed={merged.list.loadMoreClosed}
                staleDays={null}
                now={clock}
                focusUid={returnTo}
                onOpen={(item) => {
                  setReturnTo(null)
                  walk.open(item.uid)
                }}
                asks={{
                  needs: merged.needs,
                  stoppedForSignIn: merged.stoppedForSignIn,
                  itemOf: merged.itemOf
                }}
                offline={merged.offline}
                focusFallback={scroll}
                scroller={scroll}
              />
              {note()}
            </fieldset>
          </div>
        )}
      </div>
    </BotGroupFacePicturesContext.Provider>
  )
}
