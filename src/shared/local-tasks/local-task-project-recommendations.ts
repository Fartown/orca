import type { Project } from '../project/project-types'
import type { LocalTaskProject } from './local-task-types'
import { suggestLocalTaskPrefix, takenLocalTaskPrefixes } from './local-task-prefix-suggestion'

type NamedProject = Pick<Project, 'id' | 'displayName'>

export type LocalTaskProjectRecommendation<P extends NamedProject = Project> = {
  project: P
  prefix: string
}

/** Orca projects no task project links yet, each with a prefix no other row or project uses. */
export function recommendLocalTaskProjects<P extends NamedProject>(
  orcaProjects: readonly P[],
  taskProjects: readonly LocalTaskProject[]
): LocalTaskProjectRecommendation<P>[] {
  const linked = new Set(taskProjects.flatMap((project) => project.repos))
  const taken = takenLocalTaskPrefixes(taskProjects)
  const recommendations: LocalTaskProjectRecommendation<P>[] = []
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
