import type { LocalTask, LocalTaskProject } from '../local-task-types'
import { chooseLocalTaskRecommendationProject } from './local-task-recommendation-output'
import type { NewTaskDraft } from './local-task-recommendation-schemas'

const TITLE_MAX = 80
const NOTE = { prompt: 120, reply: 180, head: 4, kept: 20 }

function flat(text: string, max: number): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim())
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('')
}

/** A session's working title before any analysis: its own name, else its first prompt. */
export function localTaskRuleDraftTitle(
  sessionTitle: string | null | undefined,
  firstPrompt: string | null | undefined,
  agent: string | null | undefined
): string {
  return (
    flat(sessionTitle ?? '', TITLE_MAX) ||
    flat(firstPrompt ?? '', TITLE_MAX) ||
    flat(agent ?? '', TITLE_MAX) ||
    'Session'
  )
}

/**
 * The draft a session has without an analysis: its title as the task, in the task project of its
 * Orca project. Null when the library has nowhere to put it.
 */
export function buildLocalTaskRuleDraft(
  title: string,
  scope: {
    tasks: readonly LocalTask[]
    projects: readonly LocalTaskProject[]
    orcaProject: { id: string; name: string } | null
  }
): NewTaskDraft | null {
  const project = chooseLocalTaskRecommendationProject({ ...scope, offeredRefs: [] }, null)
  return project
    ? {
        kind: 'new',
        task: { title: flat(title, 200) || 'Session', description: '' },
        projectId: project.projectId,
        ...(project.newProject ? { newProject: project.newProject } : {}),
        parentId: null,
        reason: ''
      }
    : null
}

/** One finished turn as a line the analysis can read; the first turns and the latest stay. */
export function appendLocalTaskTurnNote(
  notes: readonly string[],
  prompt: string | null | undefined,
  reply: string | null | undefined
): string[] {
  const asked = flat(prompt ?? '', NOTE.prompt)
  const said = flat(reply ?? '', NOTE.reply)
  if (!asked && !said) {
    return [...notes]
  }
  const next = [...notes, `${asked || '(no prompt)'} → ${said || '(no reply)'}`]
  return next.length > NOTE.kept
    ? [...next.slice(0, NOTE.head), ...next.slice(-(NOTE.kept - NOTE.head))]
    : next
}
