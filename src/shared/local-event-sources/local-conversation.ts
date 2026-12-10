// A conversation whose source this machine reads itself (local-event-sources): its turns are told
// to a provider on this host, never to Orca Cloud, and no Orca account change resets them.

export const LOCAL_CONVERSATION_SOURCE = 'local'

export function isLocalConversation(key: { source: string }): boolean {
  return key.source === LOCAL_CONVERSATION_SOURCE
}

/** `<provider>:<thread>`: the provider that reads the source, and its own id for the thread. */
export function localConversationId(provider: string, thread: string): string {
  return `${provider}:${thread}`
}

/** The provider and its thread id; null when the id names none. */
export function parseLocalConversationId(
  externalId: string
): { provider: string; thread: string } | null {
  const separator = externalId.indexOf(':')
  return separator > 0 && separator < externalId.length - 1
    ? { provider: externalId.slice(0, separator), thread: externalId.slice(separator + 1) }
    : null
}
