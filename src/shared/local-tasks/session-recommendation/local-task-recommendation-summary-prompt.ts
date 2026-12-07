export const LOCAL_TASK_SESSION_SUMMARY_MAX = 200

/** What the host kept of an ended session; it reads no transcript for this. */
export type LocalTaskSessionSummaryMaterial = {
  title: string | null
  /** One line per finished turn, oldest first: `asked → answered`. */
  turnNotes: readonly string[]
  /** The agent's last words. */
  lastReply: string | null
}

const INSTRUCTIONS = `A coding-agent conversation has ended. Write what it came to, for the person who ran it and will read this days later to decide whether the work is finished.

Rules:
- One or two sentences, at most ${LOCAL_TASK_SESSION_SUMMARY_MAX} characters, plain text: no Markdown, no quotes, no preamble.
- Say what was done and what is still open. If nothing was finished, say where it stopped.
- State only what the material shows. Do not guess at results it does not mention.
- Write in the language the person used in the conversation.`

export function renderLocalTaskSessionSummaryPrompt(
  material: LocalTaskSessionSummaryMaterial
): string {
  const parts = [INSTRUCTIONS]
  if (material.title) {
    parts.push(`Conversation title:\n${material.title}`)
  }
  if (material.turnNotes.length > 0) {
    parts.push(`Turns, oldest first (asked → answered):\n${material.turnNotes.join('\n')}`)
  }
  if (material.lastReply) {
    parts.push(`The agent's last reply:\n${material.lastReply}`)
  }
  return parts.join('\n\n')
}

/** The model's answer as one line of plain text; null when it gave none. */
export function parseLocalTaskSessionSummary(raw: string): string | null {
  const text = raw
    .replace(/```[a-z]*\n?|```/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    // Why escapes: the orcad server bundle must stay ASCII.
    .replace(/^["'\u201c\u300c]+|["'\u201d\u300d]+$/g, '')
  if (!text) {
    return null
  }
  return text.length > LOCAL_TASK_SESSION_SUMMARY_MAX
    ? `${text.slice(0, LOCAL_TASK_SESSION_SUMMARY_MAX - 1)}\u2026`
    : text
}
