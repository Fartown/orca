import { parseExecutionHostId } from '../execution-host/execution-host'
import { selectSafePairedServerArg, type NamedPairedEnvironment } from './paired-server-selector'
import type { ProjectSessionItem, ProjectSessionReadRoute } from './types'

const DEFAULT_READ_LIMIT = 80

function buildReadRoute(
  address: string,
  orcaSessionId: string | null,
  environment?: string
): ProjectSessionReadRoute | null {
  const common = { ...(environment ? { environment } : {}), limit: DEFAULT_READ_LIMIT }
  if (address.startsWith('orca_session_id:') && orcaSessionId) {
    return { kind: 'agent', id: orcaSessionId, ...common }
  }
  if (address.startsWith('term_')) {
    return { kind: 'terminal', terminal: address, ...common }
  }
  return null
}

export function resolveSessionRoutes(args: {
  address: string | null
  orcaSessionId: string | null
  effectiveHostId: string
  environmentId: string | null
  environmentName: string | null
  unsavedRemote: boolean
  minimal: boolean
  localEnvironmentExplicit?: boolean
  pairedEnvironments: readonly NamedPairedEnvironment[]
  envById: ReadonlyMap<string, NamedPairedEnvironment>
}): Pick<ProjectSessionItem, 'reachableForMail' | 'unreachableReason' | 'mailRoute' | 'readRoute'> {
  const { address, orcaSessionId, minimal } = args
  if (!address) {
    return {
      reachableForMail: false,
      unreachableReason: 'no_address',
      mailRoute: null,
      readRoute: null
    }
  }
  if (args.unsavedRemote) {
    return {
      reachableForMail: false,
      unreachableReason: 'unsaved_remote_environment',
      mailRoute: { kind: 'unsaved_remote', to: address, executableHere: false },
      readRoute: null
    }
  }
  const parsedHost = parseExecutionHostId(args.effectiveHostId)
  if (parsedHost?.kind === 'runtime') {
    const envId = args.environmentId ?? parsedHost.environmentId
    const environment = args.envById.get(envId) ?? {
      id: envId,
      name: args.environmentName ?? envId
    }
    const selector = selectSafePairedServerArg(args.pairedEnvironments, environment)
    return {
      reachableForMail: true,
      unreachableReason: null,
      mailRoute: { kind: 'paired_server', on: selector, environmentId: envId, to: address },
      readRoute: minimal ? null : buildReadRoute(address, orcaSessionId, selector)
    }
  }
  const environment = args.localEnvironmentExplicit ? 'local' : undefined
  return {
    reachableForMail: true,
    unreachableReason: null,
    mailRoute: { kind: 'local', to: address, ...(environment ? { environment } : {}) },
    readRoute: minimal ? null : buildReadRoute(address, orcaSessionId, environment)
  }
}
