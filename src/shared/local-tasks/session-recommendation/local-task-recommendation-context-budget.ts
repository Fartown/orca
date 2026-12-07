import { buildLocalTaskIndex, localTaskCategory } from '../local-task-grouping'
import { localTaskDepth } from '../local-task-hierarchy'
import { isTerminalLocalTaskCategory } from '../local-task-model'
import type { LocalTask, LocalTaskProject } from '../local-task-types'
import {
  localTaskRecommendationPromptSections,
  type LocalTaskRecommendationCandidateLine,
  type LocalTaskRecommendationPromptContext
} from './local-task-recommendation-prompt'

/** Everything read about one session before the budget; lists run oldest first. */
export type LocalTaskRecommendationMaterials = {
  sessionTitle: string | null
  userMessages: readonly string[]
  /** The agent's last reply of each turn. */
  conclusions: readonly string[]
  /** The host's own one-line note of each finished turn. */
  turnNotes: readonly string[]
  work: {
    branch: string | null
    files: readonly string[]
    commits: readonly string[]
    pullRequest: string | null
  } | null
  tasks: readonly LocalTask[]
  projects: readonly LocalTaskProject[]
  /** The Orca project the session's workspace belongs to; its task projects give the candidates. */
  orcaProjectId: string | null
  requirements: readonly string[]
  decisions: readonly string[]
  currentTask: { ref: string; title: string; description: string } | null
}

/** The prompt's material is cut to about this many characters (section 5.6.3). */
export const LOCAL_TASK_RECOMMENDATION_CONTEXT_MAX = 16_000

const MESSAGES = { head: 4, tail: 6, chars: 600 }
const CONCLUSIONS = { count: 3, chars: 1_200 }
const TURN_NOTES = { count: 12, chars: 320 }
const LINKS = 5
const FILES = 30
const COMMITS = 5
const CANDIDATES = 40
const CANDIDATE_DESCRIPTION = 200
const REQUIREMENTS = 20
const DECISIONS = 10
const URL = /https?:\/\/[^\s<>()"'`]+/g

function cut(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : flat
}

/** The first messages set the goal and the last ones say where it went; the middle goes first. */
function keepMessages(messages: readonly string[]): string[] {
  const kept =
    messages.length > MESSAGES.head + MESSAGES.tail
      ? [...messages.slice(0, MESSAGES.head), ...messages.slice(-MESSAGES.tail)]
      : [...messages]
  return kept.map((message) => cut(message, MESSAGES.chars)).filter(Boolean)
}

/** Evenly spread notes of the whole conversation, first and last included. */
function keepTurnNotes(notes: readonly string[]): string[] {
  const { count } = TURN_NOTES
  const picked =
    notes.length > count
      ? Array.from(
          { length: count },
          (_, index) => notes[Math.round((index * (notes.length - 1)) / (count - 1))] ?? ''
        )
      : [...notes]
  return picked.map((note) => cut(note, TURN_NOTES.chars)).filter(Boolean)
}

/** Links are only named to the model; nothing here or later fetches them. */
function linksIn(messages: readonly string[]): string[] {
  const links = new Set<string>()
  for (const message of messages) {
    for (const match of message.matchAll(URL)) {
      links.add(match[0].replace(/[.,;:!?]+$/, ''))
    }
  }
  return [...links].slice(0, LINKS)
}

/**
 * Unfinished tasks of the task projects bound to the session's Orca project, most recently active
 * first. Only these refs are offered; the output parser drops any other the model writes.
 */
export function localTaskRecommendationCandidates(
  tasks: readonly LocalTask[],
  projects: readonly LocalTaskProject[],
  orcaProjectId: string | null
): LocalTaskRecommendationCandidateLine[] {
  if (!orcaProjectId) {
    return []
  }
  const bound = new Set(
    projects.filter((project) => project.repos.includes(orcaProjectId)).map((p) => p.id)
  )
  const index = buildLocalTaskIndex(projects, tasks)
  const activity = (task: LocalTask) => Math.max(task.updatedAt, task.latestProgress?.at ?? 0)
  return tasks
    .filter((task) => {
      const category = localTaskCategory(task, index)
      return bound.has(task.projectId) && category && !isTerminalLocalTaskCategory(category)
    })
    .toSorted((a, b) => activity(b) - activity(a))
    .slice(0, CANDIDATES)
    .map((task) => ({
      ref: task.ref,
      title: cut(task.title, 200),
      depth: localTaskDepth(task, index.tasksById),
      parentRef: (task.parentId && index.tasksById.get(task.parentId)?.ref) || null,
      status: index.statusesById.get(task.statusId)?.name ?? '',
      description: cut(task.description, CANDIDATE_DESCRIPTION),
      latestProgress: task.latestProgress ? cut(task.latestProgress.body, 200) : null
    }))
}

function size(context: LocalTaskRecommendationPromptContext): number {
  return localTaskRecommendationPromptSections(context).join('\n\n').length
}

/** Drops one item of the least useful section that has one; false when nothing is left to cut. */
function trimOnce(context: LocalTaskRecommendationPromptContext): boolean {
  if (context.currentTask) {
    context.currentTask = null
    return true
  }
  // Section 5.6.3's table, read from the bottom up.
  const lists: unknown[][] = [
    context.decisions,
    context.requirements,
    context.candidates,
    context.work?.commits ?? [],
    context.work?.files ?? [],
    context.links,
    context.earlierTurns,
    context.conclusions,
    context.userMessages
  ]
  const list = lists.find((items) => items.length > 0)
  list?.pop()
  return list !== undefined
}

/** The materials capped item by item, then cut from the least useful section until they fit. */
export function boundLocalTaskRecommendationContext(
  materials: LocalTaskRecommendationMaterials,
  max = LOCAL_TASK_RECOMMENDATION_CONTEXT_MAX
): { context: LocalTaskRecommendationPromptContext; offeredRefs: string[]; size: number } {
  const work = materials.work
  const context: LocalTaskRecommendationPromptContext = {
    sessionTitle: materials.sessionTitle ? cut(materials.sessionTitle, 200) : null,
    userMessages: keepMessages(materials.userMessages),
    conclusions: materials.conclusions
      .slice(-CONCLUSIONS.count)
      .map((text) => cut(text, CONCLUSIONS.chars))
      .filter(Boolean),
    earlierTurns: keepTurnNotes(materials.turnNotes),
    links: linksIn(materials.userMessages),
    work: work
      ? {
          branch: work.branch,
          files: work.files.slice(0, FILES),
          commits: work.commits.slice(0, COMMITS).map((subject) => cut(subject, 200)),
          pullRequest: work.pullRequest
        }
      : null,
    candidates: localTaskRecommendationCandidates(
      materials.tasks,
      materials.projects,
      materials.orcaProjectId
    ),
    requirements: materials.requirements.slice(0, REQUIREMENTS).map((line) => cut(line, 200)),
    decisions: materials.decisions.slice(0, DECISIONS).map((line) => cut(line, 300)),
    currentTask: materials.currentTask
      ? {
          ref: materials.currentTask.ref,
          title: cut(materials.currentTask.title, 200),
          description: cut(materials.currentTask.description, 600)
        }
      : null
  }
  let total = size(context)
  while (total > max && trimOnce(context)) {
    total = size(context)
  }
  return { context, offeredRefs: context.candidates.map((line) => line.ref), size: total }
}
