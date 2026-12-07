/** One candidate task as the prompt lists it; the model refers to it by `ref` only. */
export type LocalTaskRecommendationCandidateLine = {
  ref: string
  title: string
  /** 1 for a top-level task (a requirement), 2 for its task, 3 for a subtask. */
  depth: number
  parentRef: string | null
  status: string
  description: string
  latestProgress: string | null
}

/** Everything the model reads about one session, already capped to the prompt budget. */
export type LocalTaskRecommendationPromptContext = {
  sessionTitle: string | null
  userMessages: string[]
  conclusions: string[]
  /** One line per earlier turn, for a conversation too long to read whole. */
  earlierTurns: string[]
  links: string[]
  work: {
    branch: string | null
    files: string[]
    commits: string[]
    pullRequest: string | null
  } | null
  candidates: LocalTaskRecommendationCandidateLine[]
  requirements: string[]
  decisions: string[]
  /** The task the session already belongs to, or its source session's task. */
  currentTask: { ref: string; title: string; description: string } | null
}

const INSTRUCTIONS = `You file one coding-agent conversation into the user's task list. Read the material below and decide which task the conversation is working on.

Rules:
- Reply with exactly one JSON object and nothing else: no explanation, no Markdown code fence.
- Tasks are divided by work goal. A single clue, such as touching the same requirement document, the same branch or the same files, never decides where the conversation belongs.
- Hierarchy: prefer placing a new task under a level-1 task (a requirement), so the new task sits at level 2. Place it under a level-2 task (making it level 3) only when the new work is clearly part of that task. When no requirement fits, set parentRef to null so the task sits directly in the project. Never use a level-3 task as the parent.
- If the conversation only asks a question or chats, with no piece of work worth tracking, answer with decision "none".
- Refer to candidate tasks only by their ref (like SHOP-12), never by id, and only to refs listed under "Candidate tasks".
- Write title, description and reason in the language the user writes in. Title: a short work goal, at most 80 characters. Description: one or two sentences on the goal and scope, at most 600 characters. Reason: one sentence, at most 120 characters.

Decisions:
- "new": the work needs a new task. Give title, description and parentRef (a candidate ref or null).
- "existing": the work continues one candidate task. Give taskRef, plus title and description for the case the user wants a new task instead.
- "choose": two or three candidate tasks fit about equally well. Give candidateRefs, plus title and description.
- "none": a question or a chat. Give reason only.

Answer with this shape (omit nothing; use null or [] where a field does not apply):
{"decision": "new", "title": "...", "description": "...", "parentRef": null, "taskRef": null, "candidateRefs": [], "reason": "..."}`

function section(heading: string, lines: readonly string[]): string {
  return `## ${heading}\n${lines.length > 0 ? lines.join('\n') : '(none)'}`
}

function numbered(items: readonly string[]): string[] {
  return items.map((item, index) => `${index + 1}. ${item}`)
}

function candidateLine(candidate: LocalTaskRecommendationCandidateLine): string {
  const facts = [
    `level ${candidate.depth}`,
    candidate.status,
    candidate.parentRef ? `parent ${candidate.parentRef}` : 'top level'
  ]
  const lines = [`- ${candidate.ref} (${facts.join(', ')}): ${candidate.title}`]
  if (candidate.description) {
    lines.push(`  Description: ${candidate.description}`)
  }
  if (candidate.latestProgress) {
    lines.push(`  Latest progress: ${candidate.latestProgress}`)
  }
  return lines.join('\n')
}

function workLines(work: LocalTaskRecommendationPromptContext['work']): string[] {
  if (!work) {
    return []
  }
  return [
    ...(work.branch ? [`Branch: ${work.branch}`] : []),
    ...(work.pullRequest ? [`Pull request: ${work.pullRequest}`] : []),
    ...(work.files.length > 0 ? ['Changed files:', ...work.files.map((file) => `- ${file}`)] : []),
    ...(work.commits.length > 0
      ? ['Recent commits:', ...work.commits.map((commit) => `- ${commit}`)]
      : [])
  ]
}

/** The material sections in budget order: the first ones matter most and are cut last. */
export function localTaskRecommendationPromptSections(
  context: LocalTaskRecommendationPromptContext
): string[] {
  return [
    section('User messages', numbered(context.userMessages)),
    section('Agent conclusions', numbered(context.conclusions)),
    section('Earlier turns, oldest first (what the user asked → how the agent ended)', [
      ...numbered(context.earlierTurns)
    ]),
    section('Conversation title', context.sessionTitle ? [context.sessionTitle] : []),
    section('Links in the conversation', context.links),
    section('Workspace', workLines(context.work)),
    section('Candidate tasks', context.candidates.map(candidateLine)),
    section('Requirement documents in the repository', context.requirements),
    section('Earlier recommendations in this project and what the user did', context.decisions),
    section(
      'Task this conversation already belongs to',
      context.currentTask
        ? [
            `${context.currentTask.ref}: ${context.currentTask.title}`,
            ...(context.currentTask.description
              ? [`Description: ${context.currentTask.description}`]
              : [])
          ]
        : []
    )
  ]
}

/** The whole prompt: fixed instructions, then the session's material. */
export function renderLocalTaskRecommendationPrompt(
  context: LocalTaskRecommendationPromptContext
): string {
  return [INSTRUCTIONS, ...localTaskRecommendationPromptSections(context)].join('\n\n')
}
