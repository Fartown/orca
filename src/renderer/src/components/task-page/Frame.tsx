import type { TaskPageGroups } from './task-page-groups'
import { TaskPageListChrome } from './ListChrome'
import { TaskPageContent } from './Content'
import { RailPage, RailPageBody } from '@/components/rail-page/RailPage'
import { TaskPageListBands } from './ListBands'
import { useBotItemsTaskSourceActive } from '@/components/bot-items-task-source/BotItemsSourceButton'
import { BotItemsTaskSource } from '@/components/bot-items-task-source/BotItemsTaskSource'
export function TaskPageFrame({ groups }: { groups: TaskPageGroups }): React.JSX.Element | null {
  const botItemsActive = useBotItemsTaskSourceActive()
  return (
    <RailPage>
      {botItemsActive ? (
        <TaskPageListBands groups={groups} />
      ) : (
        <TaskPageListChrome groups={groups} />
      )}
      <RailPageBody>
        {botItemsActive ? <BotItemsTaskSource /> : <TaskPageContent groups={groups} />}
      </RailPageBody>
    </RailPage>
  )
}
