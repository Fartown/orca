import { AGENT_SESSION_CONVERSATION_NAME_MAX_LENGTH } from '../agent-session/conversation-naming/agent-session-conversation-name'

// A long run after a mention reads as prose.
const MAX_SPACED_MEMBER_NAME = 64

/** The composer's own `@` scanning, passed in so this module never imports the composer back. */
export type MentionTriggerScan = {
  isMentionTriggerAt: (value: string, at: number) => boolean
  runStartBefore: (text: string, end: number) => number
  firstMentionTriggerInRun: (text: string, end: number) => number
}

export type MentionTriggerMatch = { query: string; start: number; sessionOnly?: true }

/** The `@` or `#` token before the caret: one word, or several while a known candidate's name still
 *  matches them (`@eng n`). `#` searches sessions only and opens after whitespace, never `##`. */
export function matchMemberOrSessionTrigger(
  before: string,
  scan: MentionTriggerScan,
  nameMatches?: (query: string) => boolean,
  sessionNameMatches?: (query: string) => boolean
): MentionTriggerMatch | null {
  const opensAt = (sigil: '@' | '#', at: number): boolean =>
    sigil === '@' ? scan.isMentionTriggerAt(before, at) : at === 0 || /\s/.test(before[at - 1])
  const spacedName = (sigil: '@' | '#'): MentionTriggerMatch | null => {
    const matches = sigil === '@' ? nameMatches : sessionNameMatches
    if (!matches) {
      return null
    }
    const limit =
      sigil === '#' ? AGENT_SESSION_CONVERSATION_NAME_MAX_LENGTH : MAX_SPACED_MEMBER_NAME
    let start = before.lastIndexOf(sigil)
    while (start > 0 && before.length - start - 1 <= limit && !opensAt(sigil, start)) {
      start = before.lastIndexOf(sigil, start - 1)
    }
    if (start >= 0 && sigil === '@' && opensAt(sigil, start)) {
      // Later `@`s in one unspaced run belong to the first one's query.
      start = scan.firstMentionTriggerInRun(before, start + 1)
    }
    if (
      start < 0 ||
      before.length - start - 1 > limit ||
      (sigil === '#' && before[start + 1] === '#')
    ) {
      return null
    }
    const query = before.slice(start + 1)
    return /^[^\s][^\n]*$/.test(query) && matches(query)
      ? { query, start, ...(sigil === '#' && { sessionOnly: true as const }) }
      : null
  }
  const runStart = scan.runStartBefore(before, before.length)
  // The run's own leading `#` owns it; otherwise its first `@` trigger does.
  const sessionSingle = before[runStart] === '#' && before[runStart + 1] !== '#'
  const single = sessionSingle ? runStart : scan.firstMentionTriggerInRun(before, before.length)
  if (single !== -1) {
    // A known multiword name can contain the other sigil, as in `@Ops #1`.
    const enclosing = spacedName(sessionSingle ? '@' : '#')
    if (enclosing && enclosing.start < single) {
      return enclosing
    }
    return {
      query: before.slice(single + 1),
      start: single,
      ...(sessionSingle && { sessionOnly: true as const })
    }
  }
  return spacedName('@') ?? spacedName('#')
}
