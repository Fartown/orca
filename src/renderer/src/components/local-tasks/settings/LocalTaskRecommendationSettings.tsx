import { useMemo, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Switch } from '@/components/ui/switch'
import { SourceControlTextActionAgentPicker } from '@/components/settings/source-control/text-actions/SourceControlTextActionAgentPicker'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import { LOCAL_COMMIT_MESSAGE_HOST_KEY } from '../../../../../shared/source-control/ai/generation/commit-message-host-key'
import { resolveCommitMessageAgentChoice } from '../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { readSourceControlAiModelChoiceForHost } from '../../../../../shared/source-control/ai/settings/source-control-ai-model-selection'
import type { SourceControlAiModelChoice } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings-types'
import {
  isLocalTaskCloseSummaryOn,
  parseLocalTaskRecommendAgent,
  type LocalTaskRecommendAgent
} from '../../../../../shared/local-tasks/session-recommendation/local-task-recommendation-preferences'
import type { LocalTaskEndpointKey } from '@/local-tasks/local-task-endpoints'
import {
  LOCAL_TASK_AUTO_RECOMMEND_PREFERENCE_KEY,
  LOCAL_TASK_CLOSE_SUMMARY_PREFERENCE_KEY,
  LOCAL_TASK_RECOMMEND_AGENT_PREFERENCE_KEY
} from '@/local-tasks/local-task-preference-keys'
import {
  isLocalTasksWritable,
  localTasksDomainStore,
  selectLocalTasksPartition,
  useLocalTasksDomain
} from '@/local-tasks/local-tasks-domain-store'
import { localTasksClient } from '@/local-tasks/local-tasks-runtime-client'
import { runLocalTaskWrite } from '@/local-tasks/local-task-writes'
import {
  isLocalTaskLibraryAutoRecommendOn,
  selectLocalTaskRecommendationEndpoints
} from '@/local-tasks/session-recommendation/local-task-recommendation-selectors'
import { useLocalTaskHostLabel } from '../LocalTaskHostLabel'
import { LocalTaskSettingsRow } from './LocalTaskSettingsControls'

/** Writes one library's preference, shown at once and put back when the library refuses it. */
async function saveFor(
  endpoint: LocalTaskEndpointKey,
  key: string,
  value: string | null
): Promise<void> {
  const writer = localTasksDomainStore.getState().writer(endpoint)
  const previous =
    selectLocalTasksPartition(localTasksDomainStore.getState(), endpoint)?.preferences[key] ?? null
  writer.applyPreferences({ [key]: value })
  if (!(await runLocalTaskWrite(() => localTasksClient.setPreference(key, value, endpoint)))) {
    writer.applyPreferences({ [key]: previous })
  }
}

function modelChoiceOf(stored: LocalTaskRecommendAgent | null): SourceControlAiModelChoice {
  const agent = stored && isTuiAgent(stored.agentId) ? stored.agentId : null
  if (!agent || !stored?.model) {
    return {}
  }
  return {
    selectedModelByAgent: { [agent]: stored.model },
    ...(stored.thinkingLevel
      ? { selectedThinkingByModel: { [stored.model]: stored.thinkingLevel } }
      : {})
  }
}

/** The agent and model one library analyzes sessions with; unset follows chat naming. */
function RecommendAgentPicker({
  endpoint,
  disabled
}: {
  endpoint: LocalTaskEndpointKey
  disabled: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const raw = useLocalTasksDomain(
    (state) =>
      selectLocalTasksPartition(state, endpoint)?.preferences[
        LOCAL_TASK_RECOMMEND_AGENT_PREFERENCE_KEY
      ] ?? null
  )
  const stored = useMemo(() => parseLocalTaskRecommendAgent(raw), [raw])
  const defaults = useAppStore(
    useShallow((state) => ({
      agent: state.settings?.defaultTuiAgent,
      disabled: state.settings?.disabledTuiAgents
    }))
  )
  // Why: a pick reports its agent, then its model, in one go; the model belongs to that agent.
  const picked = useRef<string | null>(null)
  const agent = stored && isTuiAgent(stored.agentId) ? stored.agentId : null
  const save = (next: LocalTaskRecommendAgent | null): void =>
    void saveFor(endpoint, LOCAL_TASK_RECOMMEND_AGENT_PREFERENCE_KEY, next && JSON.stringify(next))
  return (
    <div className="w-[220px]">
      <SourceControlTextActionAgentPicker
        actionId="conversationName"
        agent={agent}
        disabled={disabled}
        defaultAgentLabel={t('localTasks.settings.recommendAgentDefault', 'Default')}
        draft={{
          commandInputTemplate: '{basePrompt}',
          agentArgs: '',
          modelChoice: modelChoiceOf(stored)
        }}
        onAgentChange={(value) => {
          picked.current = isTuiAgent(value) ? value : null
          save(picked.current ? { agentId: picked.current } : null)
        }}
        onChange={(choice) => {
          const chosen =
            picked.current ??
            agent ??
            resolveCommitMessageAgentChoice(null, defaults.agent, defaults.disabled)
          picked.current = null
          if (!chosen || !isTuiAgent(chosen)) {
            return
          }
          const model = readSourceControlAiModelChoiceForHost(
            choice,
            LOCAL_COMMIT_MESSAGE_HOST_KEY,
            chosen
          )
          const thinkingLevel = model ? choice?.selectedThinkingByModel?.[model] : undefined
          save({
            agentId: chosen,
            ...(model ? { model } : {}),
            ...(thinkingLevel ? { thinkingLevel } : {})
          })
        }}
      />
    </div>
  )
}

/** One library's switch and agent; with several libraries each row names its library. */
function LibraryRows({
  endpoint,
  named
}: {
  endpoint: LocalTaskEndpointKey
  named: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const label = useLocalTaskHostLabel(endpoint)
  const on = useLocalTasksDomain((state) => {
    const partition = selectLocalTasksPartition(state, endpoint)
    return partition ? isLocalTaskLibraryAutoRecommendOn(partition) : false
  })
  const summaryOn = useLocalTasksDomain((state) =>
    isLocalTaskCloseSummaryOn(
      selectLocalTasksPartition(state, endpoint)?.preferences[
        LOCAL_TASK_CLOSE_SUMMARY_PREFERENCE_KEY
      ]
    )
  )
  const writable = useLocalTasksDomain((state) => isLocalTasksWritable(state, endpoint))
  const summaryId = `local-task-close-summary-${endpoint}`
  const controlId = `local-task-auto-recommend-${endpoint}`
  const title = t('localTasks.settings.autoRecommend', 'Suggest tasks automatically')
  const offline = writable
    ? null
    : t(
        'localTasks.settings.libraryOffline',
        '{{library}} is not connected, so this can’t be changed now.',
        {
          library: label
        }
      )
  return (
    <>
      <LocalTaskSettingsRow
        controlId={controlId}
        title={named ? `${title} · ${label}` : title}
        description={
          <>
            {t(
              'localTasks.settings.autoRecommendHelp',
              'After a new session’s first 2 exchanges, its header suggests a task; nothing is created or linked until you confirm. Turned off, sessions are no longer worked out on their own; suggestions and tasks already there stay.'
            )}
            {offline ? <span className="block text-status-warning">{offline}</span> : null}
          </>
        }
        control={
          <Switch
            id={controlId}
            checked={on}
            disabled={!writable}
            onCheckedChange={(checked) =>
              void saveFor(endpoint, LOCAL_TASK_AUTO_RECOMMEND_PREFERENCE_KEY, checked ? '1' : '0')
            }
          />
        }
      />
      <LocalTaskSettingsRow
        title={t('localTasks.settings.recommendAgent', 'Agent for suggestions')}
        description={t(
          'localTasks.settings.recommendAgentHelp',
          'By default, the session’s own agent, or the one picked for chat names. Runs on the Orca that keeps {{library}}’s tasks.',
          { library: label }
        )}
        control={<RecommendAgentPicker endpoint={endpoint} disabled={!writable} />}
      />
      <LocalTaskSettingsRow
        controlId={summaryId}
        title={t('localTasks.settings.closeSummary', 'Summarize a session when it ends')}
        description={t(
          'localTasks.settings.closeSummaryHelp',
          'When a session of 2 or more exchanges ends, the agent above writes one or two sentences on what it came to, shown with its draft and on its task. Off while automatic suggestions are off.'
        )}
        control={
          <Switch
            id={summaryId}
            checked={on && summaryOn}
            disabled={!writable || !on}
            onCheckedChange={(checked) =>
              void saveFor(endpoint, LOCAL_TASK_CLOSE_SUMMARY_PREFERENCE_KEY, checked ? '1' : '0')
            }
          />
        }
      />
    </>
  )
}

/** 自动推荐任务, per task library; a library whose Orca can't recommend shows nothing. */
export function LocalTaskRecommendationSettings(): React.JSX.Element | null {
  const endpoints = useLocalTasksDomain(useShallow(selectLocalTaskRecommendationEndpoints))
  return endpoints.length === 0 ? null : (
    <>
      {endpoints.map((endpoint) => (
        <LibraryRows key={endpoint} endpoint={endpoint} named={endpoints.length > 1} />
      ))}
    </>
  )
}
