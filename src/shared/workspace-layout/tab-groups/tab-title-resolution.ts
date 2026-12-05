import type { AiVaultSessionTitle } from '../../ai-vault/contracts/ai-vault-session-title'
import type { Tab } from './tab-types'
import type { TerminalTab } from '../terminal-tab-types'
import { resolveAgentConversationLiveTitle } from '../../agent-status/presentation/agent-row-conversation-name'
import { mintAgentSessionFallbackTitle } from '../../agent-session-fallback-title'
import { isMeaningfulOpenCodeTerminalTitle } from '../../agent-status/title/providers/opencode-terminal-title'
import {
  extractFolderTitle,
  resolveMeaningfulShellOscTitle,
  stripLeadingShellSpinner
} from '../../agent-status/presentation/plain-shell-title'
import { splitWorktreeIdForFilesystem } from '../../worktree/id'
import { resolveSessionDisplayTitle } from '../../session-display-title'
import { sessionNameSlotCandidates } from '../../session-names/session-name-slot'

export type TabNameSources = {
  /** A name the user typed into the tab. */
  customTitle?: string | null
  quickCommandLabel?: string | null
  /** The program's own terminal title right now. */
  liveTitle: string
  /** The agent session's title, already checked to belong to this tab's session. */
  sessionTitle?: Pick<AiVaultSessionTitle, 'title' | 'kind'> | null
  generatedTitle?: string | null
}

type PlainShellTabFallbackSources = {
  defaultTitle?: string | null
  launchAgent?: TerminalTab['launchAgent']
  startupCwd?: string | null
  worktreeId?: string | null
}

type ResolvedPlainShellTitle = {
  title: string
  isPlainShellFolder: boolean
}

const DEFAULT_TERMINAL_ORDINAL_RE = /^Terminal (\d+)$/

export function parseTerminalDefaultOrdinal(
  defaultTitle: string | null | undefined
): number | null {
  const match = DEFAULT_TERMINAL_ORDINAL_RE.exec(defaultTitle?.trim() ?? '')
  if (!match) {
    return null
  }
  const ordinal = Number(match[1])
  return Number.isSafeInteger(ordinal) && ordinal >= 1 ? ordinal : null
}

/** Matches a plain-shell folder label ("orca") or its display-only disambiguated form ("orca · 2"). */
export function parsePlainShellFolderLabelOrdinal(
  title: string | null | undefined,
  folderTitle: string
): { matches: boolean; ordinal: number | null } {
  const trimmed = title?.trim() ?? ''
  const folder = folderTitle.trim()
  if (!trimmed || !folder) {
    return { matches: false, ordinal: null }
  }
  const trimmedLower = trimmed.toLowerCase()
  const folderLower = folder.toLowerCase()
  if (trimmedLower === folderLower) {
    return { matches: true, ordinal: null }
  }
  const prefix = `${folderLower} · `
  if (!trimmedLower.startsWith(prefix)) {
    return { matches: false, ordinal: null }
  }
  const rest = trimmed.slice(prefix.length)
  if (!/^\d+$/.test(rest)) {
    return { matches: false, ordinal: null }
  }
  const ordinal = Number(rest)
  return Number.isSafeInteger(ordinal) && ordinal >= 2
    ? { matches: true, ordinal }
    : { matches: false, ordinal: null }
}

function resolvePlainShellFallbackTitle(
  liveTitle: string,
  sources: PlainShellTabFallbackSources,
  fallback: string
): ResolvedPlainShellTitle {
  const defaultTitle = sources.defaultTitle?.trim() || undefined
  const strippedLiveTitle = stripLeadingShellSpinner(liveTitle)
  if (
    resolveMeaningfulShellOscTitle(strippedLiveTitle, defaultTitle) ||
    // Keep bare agent status glyphs (e.g. "✳") intact so they are not mistaken for a plain shell.
    (liveTitle.length > 0 && strippedLiveTitle.length === 0)
  ) {
    return { title: liveTitle, isPlainShellFolder: false }
  }
  if (!sources.launchAgent) {
    const folderPath =
      sources.startupCwd?.trim() ||
      splitWorktreeIdForFilesystem(sources.worktreeId ?? '')?.worktreePath
    const folderTitle = extractFolderTitle(folderPath)
    if (folderTitle) {
      return { title: folderTitle, isPlainShellFolder: true }
    }
  }
  return { title: liveTitle || fallback, isPlainShellFolder: false }
}

/** Upstream's name order, kept for mobile's agent-title evidence check; desktop tabs use resolveTerminalTabTitle. */
export function resolveTabNameSource(
  sources: TabNameSources,
  generatedTitlesEnabled: boolean
): string {
  const sessionTitle = sources.sessionTitle?.title.trim() ?? ''
  const sessionNamed = sources.sessionTitle?.kind === 'named'
  return (
    sources.customTitle?.trim() ||
    (isMeaningfulOpenCodeTerminalTitle(sources.liveTitle) ? sources.liveTitle : '') ||
    (sessionNamed ? sessionTitle : '') ||
    sources.quickCommandLabel?.trim() ||
    sessionTitle ||
    (generatedTitlesEnabled ? sources.generatedTitle?.trim() : '') ||
    ''
  )
}

type ResolvableTerminalTab = Pick<
  TerminalTab,
  'quickCommandLabel' | 'aiVaultTitle' | 'generatedTitle' | 'title'
> & {
  customTitle?: string | null
} & PlainShellTabFallbackSources

type SessionTabNameSources = Omit<TabNameSources, 'sessionTitle'> & {
  sessionTitle?: AiVaultSessionTitle | null
  launchAgent?: TerminalTab['launchAgent']
  defaultTitle?: string | null
}

// Why: agent tabs follow the shared session-name order (D-010): a typed name first, then the provider's
// own name, then the first eligible task; a quick-command label only names the tab below those.
// Null leaves a plain shell's bare live title to the folder fallback.
function resolveSessionTabName(
  sources: SessionTabNameSources,
  generatedTitlesEnabled: boolean,
  fallback: string
): string | null {
  const { liveTitle, sessionTitle } = sources
  // Why: agents outside the aiVaultTitle slot domain still rewrite the OSC title every frame.
  const agent =
    sessionTitle?.agent ??
    sources.launchAgent ??
    (isMeaningfulOpenCodeTerminalTitle(liveTitle) ? 'opencode' : null)
  const plainName = !agent && (sources.customTitle?.trim() || sources.quickCommandLabel?.trim())
  if (plainName) {
    return plainName
  }
  const sessionNames = sessionNameSlotCandidates(sessionTitle)
  const resolved = resolveSessionDisplayTitle({
    ...sessionNames,
    // The tab rename is the user's explicit name for this pane's session.
    userTitle: (agent && sources.customTitle?.trim()) || sessionNames.userTitle,
    providerTitle:
      sessionNames.providerTitle ??
      (agent === 'opencode' && isMeaningfulOpenCodeTerminalTitle(liveTitle) ? liveTitle : null),
    generatedTitle:
      sessionNames.generatedTitle ?? (generatedTitlesEnabled ? sources.generatedTitle : null),
    liveTitle: agent
      ? resolveAgentConversationLiveTitle(liveTitle, agent, sources.defaultTitle ?? undefined)
      : liveTitle,
    labelTitle: agent ? sources.quickCommandLabel : null,
    identityFallbackTitle: sessionTitle
      ? mintAgentSessionFallbackTitle(sessionTitle.agent, sessionTitle.sessionId)
      : // Slotless agent panes have no session id to mint from; the tab's own label is the
        // only stable name left, and callers pass the live title as `fallback`.
        (agent && sources.defaultTitle?.trim()) || null
  })
  if (agent) {
    return resolved?.title || fallback
  }
  return resolved && resolved.source !== 'live' ? resolved.title : null
}

function resolveTerminalTabTitleResult(
  tab: ResolvableTerminalTab,
  generatedTitlesEnabled: boolean,
  fallback = ''
): ResolvedPlainShellTitle {
  const liveTitle = tab.title?.trim() ?? ''
  const named = resolveSessionTabName(
    {
      customTitle: tab.customTitle,
      quickCommandLabel: tab.quickCommandLabel,
      liveTitle,
      sessionTitle: tab.aiVaultTitle,
      generatedTitle: tab.generatedTitle,
      launchAgent: tab.launchAgent,
      defaultTitle: tab.defaultTitle
    },
    generatedTitlesEnabled,
    fallback
  )
  if (named !== null) {
    return { title: named, isPlainShellFolder: false }
  }
  return resolvePlainShellFallbackTitle(liveTitle, tab, fallback)
}

export function resolveTerminalTabTitle(
  tab: ResolvableTerminalTab,
  generatedTitlesEnabled: boolean,
  fallback = ''
): string {
  return resolveTerminalTabTitleResult(tab, generatedTitlesEnabled, fallback).title
}

export type PlainShellDisambiguationTab = ResolvableTerminalTab &
  Pick<TerminalTab, 'id' | 'createdAt'>

export type PlainShellDisambiguatedLabel = {
  /** The display-only label to show (e.g. "orca" or "orca · 2"). */
  label: string
  /** Underlying folder title used to preserve the suffix across live bare-shell titles. */
  baseTitle: string
}

/**
 * Display-only labels for colliding plain-shell tabs in one worktree ("orca", "orca · 2", …).
 * Ordinals are stable across reorder, close, and sibling changes (from `defaultTitle` "Terminal N"
 * with creation-order fallback), while the suffix appears only while a collision exists.
 */
export function disambiguatePlainShellTabTitles(
  tabs: readonly PlainShellDisambiguationTab[],
  generatedTitlesEnabled: boolean
): Map<string, PlainShellDisambiguatedLabel> {
  const byFolderKey = new Map<string, { tab: PlainShellDisambiguationTab; folderTitle: string }[]>()
  for (const tab of tabs) {
    const resolved = resolveTerminalTabTitleResult(tab, generatedTitlesEnabled, tab.title)
    if (!resolved.isPlainShellFolder) {
      continue
    }
    const key = resolved.title.toLowerCase()
    const bucket = byFolderKey.get(key)
    if (bucket) {
      bucket.push({ tab, folderTitle: resolved.title })
    } else {
      byFolderKey.set(key, [{ tab, folderTitle: resolved.title }])
    }
  }
  const labels = new Map<string, PlainShellDisambiguatedLabel>()
  for (const entries of byFolderKey.values()) {
    if (entries.length < 2) {
      continue
    }
    const ordered = [...entries].sort(
      (a, b) => a.tab.createdAt - b.tab.createdAt || a.tab.id.localeCompare(b.tab.id)
    )
    const usedOrdinals = new Set<number>()
    const assigned = new Map<string, number>()
    for (const { tab } of ordered) {
      const ordinal = parseTerminalDefaultOrdinal(tab.defaultTitle)
      if (ordinal !== null && !usedOrdinals.has(ordinal)) {
        usedOrdinals.add(ordinal)
        assigned.set(tab.id, ordinal)
      }
    }
    let nextOrdinal = 1
    for (const { tab, folderTitle } of ordered) {
      let ordinal = assigned.get(tab.id)
      if (ordinal === undefined) {
        while (usedOrdinals.has(nextOrdinal)) {
          nextOrdinal += 1
        }
        ordinal = nextOrdinal
        usedOrdinals.add(ordinal)
      }
      labels.set(tab.id, {
        label: ordinal === 1 ? folderTitle : `${folderTitle} · ${ordinal}`,
        baseTitle: folderTitle
      })
    }
  }
  return labels
}

/**
 * Resolves a terminal tab's display title, keeping a precomputed disambiguation label whenever the
 * live title still resolves to the same plain-shell folder (e.g. "Terminal 2" → "zsh" → "pwsh.exe")
 * and dropping it as soon as a meaningful command, agent title, or rename takes over.
 */
export function applyPlainShellDisambiguation(
  tab: ResolvableTerminalTab,
  generatedTitlesEnabled: boolean,
  disambiguated: PlainShellDisambiguatedLabel | undefined,
  fallback = ''
): string {
  const resolved = resolveTerminalTabTitleResult(tab, generatedTitlesEnabled, fallback)
  if (
    disambiguated &&
    resolved.isPlainShellFolder &&
    resolved.title.toLowerCase() === disambiguated.baseTitle.toLowerCase()
  ) {
    return disambiguated.label
  }
  return resolved.title
}

export function resolveUnifiedTabLabel(
  tab:
    | (Pick<
        Tab,
        'customLabel' | 'quickCommandLabel' | 'aiVaultTitle' | 'generatedLabel' | 'label'
      > &
        Partial<Pick<Tab, 'contentType' | 'worktreeId'>> &
        PlainShellTabFallbackSources)
    | undefined,
  generatedTitlesEnabled: boolean,
  fallback = ''
): string {
  const liveLabel = tab?.label?.trim() ?? ''
  const named = resolveSessionTabName(
    {
      customTitle: tab?.customLabel,
      quickCommandLabel: tab?.quickCommandLabel,
      liveTitle: liveLabel,
      sessionTitle: tab?.aiVaultTitle,
      generatedTitle: tab?.generatedLabel,
      launchAgent: tab?.launchAgent,
      defaultTitle: tab?.defaultTitle
    },
    generatedTitlesEnabled,
    fallback
  )
  if (named !== null) {
    return named
  }
  if (tab?.contentType === 'terminal') {
    return resolvePlainShellFallbackTitle(liveLabel, tab, fallback).title
  }
  return liveLabel || fallback
}
