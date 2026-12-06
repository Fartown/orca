import type { Repo } from '../repository/repo-types'
import { normalizeTypedName } from '../text/typed-name-normalization'
import type { RuntimeWorktreePsSummary } from '../worktree/catalog/runtime-worktree-contracts'
import type {
  ProjectSessionsAmbiguousCandidate,
  ProjectSessionsMatchSource,
  ProjectSessionsMergeMode
} from './types'

const INTERNAL_KEY_SEP = '\0'
const HOST_CHECKOUT_PREFIX = 'host-checkout:'
const PROJECT_DEFAULT_PREFIX = 'project-default:'
const HOST_PROJECT_PREFIX = 'host-project:'

type ProjectEquivalenceErrorData = {
  candidates?: ProjectSessionsAmbiguousCandidate[]
  nextSteps?: string[]
}

export class ProjectEquivalenceError extends Error {
  readonly code: 'project_not_found' | 'ambiguous_project'
  readonly data?: ProjectEquivalenceErrorData

  constructor(
    code: 'project_not_found' | 'ambiguous_project',
    message: string,
    data?: ProjectEquivalenceErrorData
  ) {
    super(message)
    this.code = code
    if (data) {
      this.data = data
    }
  }
}

export type ScopedRepoEntry = {
  internalRepoId: string
  rawRepoId: string
  endpointHostId: string
  /** Original execution partition before managed SSH folding, including paired downstream SSH. */
  rawHostId: string
  /** Effective display and delivery host after managed SSH folding. */
  effectiveHostId: string
  effectiveHostKey: string
  hostLabel: string
  environmentId: string | null
  environmentName: string | null
  unsavedRemote: boolean
  repo: Repo
  rawProjectId: string
  authoritativeProjectId: string | null
  isFolderWorkspace: boolean
}

export type ScopedWorktreeEntry = {
  worktree: RuntimeWorktreePsSummary
  endpointHostId: string
  rawHostId: string
  effectiveHostId: string
  effectiveHostKey: string
  hostLabel: string
  environmentId: string | null
  environmentName: string | null
  unsavedRemote: boolean
  internalRepoId: string | null
  rawRepoId: string
  truncated: boolean
  durationMs?: number
}

export type ManagedHostFoldResolution = {
  /** Maps rawHostId -> displayed/effective hostId. */
  foldedToHostId: Map<string, string>
  /** Maps effective hostId -> user-configured display label override (e.g. SSH target name). */
  labelOverrideByHostId: Map<string, string>
  /** Set of raw hostIds that were merged away and should be skipped when building final host/session lists. */
  mergedAwayHostIds: Set<string>
}

export type LogicalProjectGroup = {
  internalGroupKey: string
  projectSelector: string
  authoritativeProjectId: string | null
  isProtectedCheckoutGroup: boolean
  isLocalSyntheticGroup: boolean
  displayName: string
  entries: ScopedRepoEntry[]
  hostIds: string[]
}

export type ResolvedProjectSelection = {
  project: {
    projectSelector: string
    projectId: string | null
    displayName: string
    mergeMode: ProjectSessionsMergeMode
  }
  anchorRawHostId: string | null
  anchorEffectiveHostId: string | null
  anchorWorktreeId: string | null
  callerWorktrees: readonly ScopedWorktreeEntry[]
  matchedRepos: {
    entry: ScopedRepoEntry
    matchSource: ProjectSessionsMatchSource
  }[]
  matchedWorktrees: {
    entry: ScopedWorktreeEntry
    matchSource: ProjectSessionsMatchSource
  }[]
  fold: ManagedHostFoldResolution
}

export function isLocalSyntheticProjectId(projectId: string): boolean {
  return (
    projectId.startsWith('repo:') ||
    projectId.startsWith('local:') ||
    projectId.startsWith('folder:') ||
    projectId.startsWith('folder-workspace:')
  )
}

export function encodeInternalKey(hostId: string, rawId: string): string {
  return `${hostId}${INTERNAL_KEY_SEP}${rawId}`
}

export function encodeHostCheckoutSelector(
  hostId: string,
  projectId: string,
  rawRepoId: string
): string {
  return `${HOST_CHECKOUT_PREFIX}${encodeURIComponent(hostId)}/${encodeURIComponent(projectId)}/${encodeURIComponent(rawRepoId)}`
}

export function encodeProjectDefaultSelector(projectId: string): string {
  return `${PROJECT_DEFAULT_PREFIX}${encodeURIComponent(projectId)}`
}

export function encodeHostProjectSelector(hostId: string, rawProjectId: string): string {
  return `${HOST_PROJECT_PREFIX}${encodeURIComponent(hostId)}/${encodeURIComponent(rawProjectId)}`
}

type ParsedExternalSelector =
  | { kind: 'host_checkout'; hostId: string; projectId: string; rawRepoId: string }
  | { kind: 'project_default'; projectId: string }
  | { kind: 'host_project'; hostId: string; rawProjectId: string }
  | { kind: 'plain'; value: string }

function parseExternalSelector(raw: string): ParsedExternalSelector {
  const trimmed = raw.trim()
  if (trimmed.startsWith(HOST_CHECKOUT_PREFIX)) {
    const parts = trimmed.slice(HOST_CHECKOUT_PREFIX.length).split('/')
    if (parts.length === 3 && parts.every((p) => p.length > 0)) {
      try {
        return {
          kind: 'host_checkout',
          hostId: decodeURIComponent(parts[0]!),
          projectId: decodeURIComponent(parts[1]!),
          rawRepoId: decodeURIComponent(parts[2]!)
        }
      } catch {
        // Fall through to plain selector
      }
    }
  }
  if (trimmed.startsWith(PROJECT_DEFAULT_PREFIX)) {
    const rest = trimmed.slice(PROJECT_DEFAULT_PREFIX.length)
    if (rest.length > 0) {
      try {
        return { kind: 'project_default', projectId: decodeURIComponent(rest) }
      } catch {
        // Fall through
      }
    }
  }
  if (trimmed.startsWith(HOST_PROJECT_PREFIX)) {
    const parts = trimmed.slice(HOST_PROJECT_PREFIX.length).split('/')
    if (parts.length === 2 && parts.every((p) => p.length > 0)) {
      try {
        return {
          kind: 'host_project',
          hostId: decodeURIComponent(parts[0]!),
          rawProjectId: decodeURIComponent(parts[1]!)
        }
      } catch {
        // Fall through
      }
    }
  }
  return { kind: 'plain', value: trimmed }
}

export function throwAmbiguousProject(
  selector: string,
  matches: readonly LogicalProjectGroup[]
): never {
  const candidates: ProjectSessionsAmbiguousCandidate[] = matches.map((group) => ({
    projectSelector: group.projectSelector,
    projectId: group.authoritativeProjectId,
    displayName: group.displayName,
    hostIds: group.hostIds
  }))
  throw new ProjectEquivalenceError(
    'ambiguous_project',
    `Project selector "${selector}" matched ${candidates.length} distinct logical projects. Pass one of data.candidates[].projectSelector verbatim to --project.`,
    { candidates }
  )
}

function pickUniqueOrThrow(
  selector: string,
  matches: readonly LogicalProjectGroup[]
): LogicalProjectGroup | null {
  if (matches.length === 1) {
    return matches[0]!
  }
  if (matches.length > 1) {
    throwAmbiguousProject(selector, matches)
  }
  return null
}

export function selectGroupByExternalSelector(
  groups: readonly LogicalProjectGroup[],
  selector: string
): LogicalProjectGroup | null {
  const value = selector.trim()
  const generated = pickUniqueOrThrow(
    value,
    groups.filter((group) => group.projectSelector === value)
  )
  if (generated) {
    return generated
  }
  const parsed = parseExternalSelector(value)

  if (parsed.kind === 'host_checkout') {
    const exact = groups.filter(
      (g) =>
        g.isProtectedCheckoutGroup &&
        g.authoritativeProjectId === parsed.projectId &&
        g.entries.some(
          (e) =>
            (e.effectiveHostKey === parsed.hostId || e.effectiveHostId === parsed.hostId) &&
            e.rawRepoId === parsed.rawRepoId
        )
    )
    return pickUniqueOrThrow(selector, exact)
  }

  if (parsed.kind === 'project_default') {
    return pickUniqueOrThrow(
      selector,
      groups.filter(
        (g) =>
          !g.isProtectedCheckoutGroup &&
          g.entries.some((entry) => entry.authoritativeProjectId === parsed.projectId)
      )
    )
  }

  if (parsed.kind === 'host_project') {
    return pickUniqueOrThrow(
      selector,
      groups.filter((g) =>
        g.entries.some(
          (e) =>
            (e.effectiveHostKey === parsed.hostId || e.effectiveHostId === parsed.hostId) &&
            e.rawProjectId === parsed.rawProjectId
        )
      )
    )
  }

  const byAuthoritativeId = pickUniqueOrThrow(
    value,
    groups.filter((g) => g.entries.some((entry) => entry.authoritativeProjectId === value))
  )
  if (byAuthoritativeId) {
    return byAuthoritativeId
  }

  const byRawProjectId = pickUniqueOrThrow(
    value,
    groups.filter((g) => g.entries.some((e) => e.rawProjectId === value))
  )
  if (byRawProjectId) {
    return byRawProjectId
  }

  const normalizedWanted = normalizeTypedName(value)
  return pickUniqueOrThrow(
    value,
    groups.filter(
      (g) =>
        normalizeTypedName(g.displayName) === normalizedWanted ||
        g.entries.some((e) => normalizeTypedName(e.repo.displayName) === normalizedWanted)
    )
  )
}
