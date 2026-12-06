import type { Project } from '../project/project-types'
import type { LocalTaskProject } from './local-task-types'
import { suggestLocalTaskPrefix, takenLocalTaskPrefixes } from './local-task-prefix-suggestion'

export type LocalTaskProjectRecommendation = { project: Project; prefix: string }

/** Orca projects no task project links yet, each with a prefix no other row or project uses. */
export function recommendLocalTaskProjects(
  orcaProjects: readonly Project[],
  taskProjects: readonly LocalTaskProject[]
): LocalTaskProjectRecommendation[] {
  const linked = new Set(taskProjects.flatMap((project) => project.repos))
  const taken = takenLocalTaskPrefixes(taskProjects)
  const recommendations: LocalTaskProjectRecommendation[] = []
  for (const project of orcaProjects) {
    if (linked.has(project.id)) {
      continue
    }
    const prefix = suggestLocalTaskPrefix(project.displayName, taken)
    taken.add(prefix)
    recommendations.push({ project, prefix })
  }
  return recommendations
}
