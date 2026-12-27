import {
  ProjectSessionCatalogParams,
  ProjectSessionClientListParams
} from '../../shared/rpc-contract/project-session-catalog-params'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { defineMethod } from '../runtime/rpc/core'
import { resolveProjectClientListAnchor } from './project-session-list-anchor'
import { readOwnProjectSessionCatalogVersion } from './project-session-catalog'
import { registerProjectSessionListener } from './project-session-listener-registry'
import { listClientProjectSessions } from './project-session-visibility'

export const PROJECT_SESSION_CATALOG_METHODS = [
  defineMethod({
    name: 'projectSessions.getProjectCatalog',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectSessionCatalogParams,
    handler: (params, ctx) => {
      const listenerToken = registerProjectSessionListener(ctx, params)
      return { ...readOwnProjectSessionCatalogVersion(ctx.runtime), listenerToken }
    }
  }),
  defineMethod({
    name: 'projectSessions.listClientSessions',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectSessionClientListParams,
    handler: async (params, ctx) => {
      if (
        (ctx.caller?.kind !== 'local-cli' && ctx.caller?.kind !== 'desktop') ||
        ctx.pairedDeviceId !== undefined ||
        ctx.plugin !== undefined ||
        (ctx.callerScope !== undefined && ctx.callerScope.kind !== 'owner')
      ) {
        throw new OrchestrationError(
          'project_session_local_workspace_required',
          'A local Orca workspace is required to list shared project sessions.'
        )
      }
      const anchor = await resolveProjectClientListAnchor(ctx.runtime, params)
      return listClientProjectSessions(ctx.runtime, anchor)
    }
  })
]
