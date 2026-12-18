// An agent's `[words](orca_session_id:<id>[@<server>])` in a chat or an item: the words open that
// session on the host that runs it, so a bot's item about a waiting session leads to the session.
import { isValidElement } from 'react'
import type { ComponentPropsWithoutRef, KeyboardEvent, ReactNode } from 'react'
import type { ExtraProps } from 'react-markdown'
import { toast } from 'sonner'
import type { CommentMarkdownExtension } from '@/components/comment-markdown/CommentMarkdown'
import { translate } from '@/i18n/i18n'
import { openOrchestrationDispatch } from '@/lib/agent-session/open/open-agent-message-sender'
import {
  focusTerminal,
  showLookupFailure,
  type LookupFailure
} from '@/lib/agent-session/open/open-located-agent-message-sender'
import { activateWorktreeAgentPane } from '@/components/sidebar/workspace-card/activity/use-worktree-agent-activation'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { AgentShowResult } from '../../../shared/agent-conversations/agent-conversation-contracts'
import type { RuntimeTerminalResolvePane } from '../../../shared/terminal/runtime/runtime-terminal-contracts'
import {
  resolveStructuredAgentSessionOwner,
  structuredAgentSessionTargetForHost
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useAppStore } from '@/store'
import { authoredNativeChatLinkUrl } from '../../../shared/native-chat/file-access/native-chat-file-link-tree'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  isSessionLinkTarget,
  parseSessionLink,
  type SessionLink
} from '../../../shared/session-status-bot-wake/session-link'

// Hast property sanitize must let through to the link renderer.
const SESSION_PROPERTY = 'dataOrcaSessionLink'

type MarkdownNode = {
  type: string
  url?: string
  data?: Record<string, unknown>
  children?: MarkdownNode[]
}

function markSessionLinks(node: MarkdownNode): void {
  for (const child of node.children ?? []) {
    // Where file paths linkify, the address was already rewritten as a file link; read what was written.
    const written = child.type === 'link' ? (authoredNativeChatLinkUrl(child) ?? child.url) : null
    if (written && parseSessionLink(written)) {
      child.data = { hName: 'var', hProperties: { [SESSION_PROPERTY]: written } }
    } else if (isSessionLinkTarget(written)) {
      // A mistyped session link stays plain words instead of opening a file of that name.
      child.data = { hName: 'span', hProperties: {} }
    } else {
      markSessionLinks(child)
    }
  }
}

/** The host a link's session runs on: the named paired server, else the host of the chat showing the link. */
function sessionLinkHost(link: SessionLink): RuntimeClientTarget | null {
  const state = useAppStore.getState()
  if (link.environment === null) {
    return state.activeWorktreeId
      ? structuredAgentSessionTargetForHost(
          resolveStructuredAgentSessionOwner(state, state.activeWorktreeId)
        )
      : { kind: 'local' }
  }
  const server = state.runtimeEnvironments.find(
    ({ id, name }) => id === link.environment || name === link.environment
  )
  return server ? { kind: 'environment', environmentId: server.id } : null
}

function openSessionLink(link: SessionLink, label: string): void {
  const host = sessionLinkHost(link)
  if (!host) {
    toast.error(
      translate(
        'sessionStatusBotWake.sessionLink.serverNotPaired',
        'This session runs on "{{server}}", which is not paired with this computer.',
        { server: link.environment ?? '' }
      )
    )
    return
  }
  void openSessionOnHost(link.address, label, host)
}

/** A terminal agent's pane is focused through its host; the party lookup only knows chats. */
async function openSessionOnHost(
  address: string,
  label: string,
  host: RuntimeClientTarget
): Promise<void> {
  // An older host has no answer here; the chat open below then says what it found.
  const shown = await callRuntimeRpc<AgentShowResult>(host, 'agent.show', { id: address }).catch(
    () => null
  )
  const place = shown?.kind === 'terminal' ? shown.places[0] : undefined
  if (!place) {
    return openOrchestrationDispatch(address, label, host)
  }
  // A tab this window holds opens as its sidebar row does, so the keyboard lands in the terminal.
  const tabId = host.kind === 'local' ? parsePaneKey(place.paneKey)?.tabId : undefined
  const held = useAppStore.getState().tabsByWorktree[place.worktreeId] ?? []
  if (tabId && held.some((tab) => tab.id === tabId)) {
    activateWorktreeAgentPane(place.worktreeId, tabId, place.paneKey)
    return
  }
  const lookupFailure = (failure: LookupFailure): void => showLookupFailure(failure, label)
  try {
    const { terminal } = await callRuntimeRpc<{ terminal: RuntimeTerminalResolvePane }>(
      host,
      'terminal.resolvePane',
      { paneKey: place.paneKey, worktreeId: place.worktreeId }
    )
    await focusTerminal(terminal.handle, host.kind === 'environment' ? host.environmentId : null, {
      lookupFailure
    })
  } catch {
    lookupFailure('unreachable')
  }
}

function wordsOf(children: ReactNode): string {
  if (typeof children === 'string') {
    return children
  }
  if (Array.isArray(children)) {
    return children.map(wordsOf).join('')
  }
  // A reply still fading in wraps each word in its own element.
  return isValidElement<{ children?: ReactNode }>(children) ? wordsOf(children.props.children) : ''
}

type MarkProps = ComponentPropsWithoutRef<'var'> & ExtraProps

/**
 * `base` with session links, marked after its own plugins and before `after`. They ride a `var`
 * element: word fade replaces every `span` renderer of a reply.
 */
export function createSessionLinkExtension(
  after: CommentMarkdownExtension['remarkPlugins'],
  base: CommentMarkdownExtension
): CommentMarkdownExtension {
  function SessionLinkMark({
    'data-orca-session-link': target,
    node: _node,
    ...props
  }: MarkProps & { 'data-orca-session-link'?: string }): React.JSX.Element {
    const link = parseSessionLink(target)
    if (!link) {
      return <var {...props} />
    }
    const open = (): void => openSessionLink(link, wordsOf(props.children))
    return (
      <a
        role="link"
        tabIndex={0}
        className="cursor-pointer underline"
        onClick={open}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === 'Enter') {
            open()
          }
        }}
      >
        {props.children}
      </a>
    )
  }
  return {
    ...base,
    remarkPlugins: [...base.remarkPlugins, () => markSessionLinks, ...after],
    sanitizeAttributes: { ...base.sanitizeAttributes, var: [SESSION_PROPERTY] },
    components: { ...base.components, var: SessionLinkMark }
  }
}
