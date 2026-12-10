import type { TaskPageComposerActionsModel } from './use-task-page-composer-actions'
import { TaskPageListChrome } from './ListChrome'
import { TaskPageContent } from './Content'
import { RailPage, RailPageBody } from '@/components/rail-page/RailPage'
import { TaskPageListBands } from './ListBands'
import { useBotItemsTaskSourceActive } from '@/components/bot-items-task-source/BotItemsSourceButton'
import { BotItemsTaskSource } from '@/components/bot-items-task-source/BotItemsTaskSource'
export function TaskPageFrame({
  model
}: {
  model: TaskPageComposerActionsModel
}): React.JSX.Element | null {
  const botItemsActive = useBotItemsTaskSourceActive()
  return (
    <RailPage>
      {botItemsActive ? <TaskPageListBands model={model} /> : <TaskPageListChrome model={model} />}
      <RailPageBody>
        {botItemsActive ? <BotItemsTaskSource /> : <TaskPageContent model={model} />}
      </RailPageBody>
    </RailPage>
  )
}
