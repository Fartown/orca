import { afterEach, describe, expect, it } from 'vitest'
import type {
  Automation,
  AutomationBotTarget
} from '../../shared/automations/automation-definition'
import type { AutomationLocalTrigger } from '../../shared/local-event-sources/automation-local-triggers'
import type { Bot } from '../../shared/bot-types'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { RuntimeAutomationController } from '../runtime/integrations/automations/runtime-automation-controller'
import type { RuntimeAutomationCreateInput } from '../runtime/integrations/automations/runtime-automation-run-context'
import type { RuntimeAutomationTargetResolvers } from '../runtime/integrations/automations/runtime-automation-target'
import { markLocalEventSourcePlugins } from './local-event-sources-here'

const RULE: AutomationLocalTrigger = {
  id: 'on-1',
  source: 'local',
  event: 'event',
  provider: 'tracker',
  kind: 'mentioned'
}
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the save path reads only these bot fields.
const BOT = { id: 'bot-1', name: 'Helper', agent: 'claude', folderWorkspaceId: 'folder-1' } as Bot
const THREAD: AutomationBotTarget = { botId: 'bot-1', runsIn: 'new', resultsTo: 'thread' }

// A host without Orca Cloud, whose store keeps what the controller writes.
function host(saved: Automation[]) {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a bot save reads and writes only these store methods.
  const store = {
    getSettings: () => ({}),
    getBots: () => [BOT],
    listAutomations: () => saved,
    createAutomation: (input: Partial<Automation>) => {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the controller reads back only what it wrote plus the id.
      const made = { ...input, id: `auto-${saved.length + 1}` } as Automation
      saved.push(made)
      return made
    },
    updateAutomation: (id: string, patch: Partial<Automation>) => {
      const at = saved.findIndex((entry) => entry.id === id)
      saved[at] = { ...saved[at], ...patch }
      return saved[at]
    }
  } as unknown as RuntimeStore
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a bot's target never consults the project resolvers.
  return new RuntimeAutomationController(store, {} as RuntimeAutomationTargetResolvers)
}

function create(controller: RuntimeAutomationController, on = [RULE], bot = THREAD) {
  return controller.create(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a bot automation's create reads only these fields.
    {
      name: 'On mentions',
      prompt: 'Answer it',
      bot,
      on,
      rrule: 'FREQ=YEARLY',
      dtstart: 0
    } as unknown as RuntimeAutomationCreateInput
  )
}

afterEach(() => markLocalEventSourcePlugins(false))

describe('saving local rules on a host', () => {
  it('saves a local rule answering in its thread where plugins run, on create and on edit', async () => {
    markLocalEventSourcePlugins(true)
    const saved: Automation[] = []
    const controller = host(saved)
    const made = await create(controller)
    expect(made.on).toEqual([RULE])
    const chat = await create(controller, [], { ...THREAD, resultsTo: 'chat' })
    const edited = await controller.update(chat.id, { on: [RULE], bot: THREAD })
    expect(edited).toMatchObject({ on: [RULE], bot: { resultsTo: 'thread' } })
  })

  it('refuses a local rule where no plugins run, and still pauses or renames a saved one', async () => {
    markLocalEventSourcePlugins(true)
    const saved: Automation[] = []
    const controller = host(saved)
    const made = await create(controller)
    const other = await create(controller, [], { ...THREAD, resultsTo: 'chat' })
    markLocalEventSourcePlugins(false)
    const refusal = /runs no plugins/
    await expect(create(controller)).rejects.toThrow(refusal)
    await expect(controller.update(other.id, { on: [RULE] })).rejects.toThrow(refusal)
    expect(await controller.update(made.id, { enabled: false, name: 'Paused' })).toMatchObject({
      enabled: false,
      name: 'Paused',
      on: [RULE]
    })
    expect(saved).toHaveLength(2)
  })
})
