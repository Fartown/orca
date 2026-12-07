import { SessionStatusBotWakeSetParams } from '../../shared/rpc-contract/session-status-bot-wake-params'
import { defineMethod, type RpcContext } from '../runtime/rpc/core'
import { botWakeControllerFor } from './bot-wake-controller'

function controllerOf(ctx: RpcContext) {
  const controller = botWakeControllerFor(ctx.runtime)
  if (!controller) {
    throw new Error('runtime_unavailable')
  }
  return controller
}

// The runtime that is called keeps the settings and watches its own sessions.
export const SESSION_STATUS_BOT_WAKE_METHODS = [
  defineMethod({
    name: 'sessionStatusBotWake.get',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: (_params, ctx) => controllerOf(ctx).view()
  }),
  defineMethod({
    name: 'sessionStatusBotWake.set',
    permission: 'settings-write',
    share: 'not-shared',
    params: SessionStatusBotWakeSetParams,
    handler: (params, ctx) => controllerOf(ctx).update(params)
  })
]
