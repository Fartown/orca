// A conversation whose source this machine reads itself (local-event-sources): its turns are told
// to a provider on this host, never to Orca Cloud, and no Orca account change resets them.

export const LOCAL_CONVERSATION_SOURCE = 'local'

export function isLocalConversation(key: { source: string }): boolean {
  return key.source === LOCAL_CONVERSATION_SOURCE
}

/**
 * `<provider>:<bot>:<thread>`: the provider that reads the source, the bot that answers, and the
 * provider's own id for the thread. Each bot has its own conversation in a thread, so one bot's
 * event never lands in another bot's chat and each keeps its own running turn and answer.
 */
export function localConversationId(provider: string, botId: string, thread: string): string {
  return `${provider}:${encodeURIComponent(botId)}:${thread}`
}

/** The provider, the answering bot and the provider's thread id; null when the id names none. */
export function parseLocalConversationId(
  externalId: string
): { provider: string; botId: string; thread: string } | null {
  const first = externalId.indexOf(':')
  const second = externalId.indexOf(':', first + 1)
  if (first <= 0 || second <= first + 1 || second >= externalId.length - 1) {
    return null
  }
  try {
    return {
      provider: externalId.slice(0, first),
      botId: decodeURIComponent(externalId.slice(first + 1, second)),
      thread: externalId.slice(second + 1)
    }
  } catch {
    return null
  }
}
