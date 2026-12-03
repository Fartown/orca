import { readlink } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { WorkbenchCommitSkill } from '../../shared/multihost-skills/workbench-contract'
import { placement, selectedAgent, type Roots } from './workbench-inventory'
import type { ReviewedSkill } from './workbench-git-selection'

export async function readSelectedCommitLinks(roots: Roots, skill: WorkbenchCommitSkill) {
  const reviewed = new Map(skill.links?.map((link) => [link.agent, link]))
  if (skill.links && reviewed.size !== skill.links.length) {
    throw new Error('Duplicate reviewed skill link')
  }
  const ids = skill.links?.map((link) => link.agent) ?? skill.agents
  const agents = ids ? ids.map((id) => selectedAgent(roots, id)) : roots.agents
  const result: ReviewedSkill['links'] = []
  for (const agent of agents) {
    const item = await placement(roots, agent, skill.name)
    const alias = join(agent.root, skill.name)
    const path = relative(roots.base, alias).split(sep).join('/')
    const canonical = join(roots.root, skill.name)
    const action =
      item.state === 'linked' && !item.nonGitLink
        ? 'link'
        : item.state === 'absent' ||
            item.state === 'disabled-copy' ||
            (item.state === 'shared' && alias !== canonical)
          ? 'remove'
          : undefined
    const expected = reviewed.get(agent.agent)
    if (expected && expected.action !== action) {
      throw new Error('The reviewed skill link changed. Reopen the commit dialog.')
    }
    if (!action) {
      continue
    }
    let target: string | null = null
    if (action === 'link') {
      const literal = await readlink(alias)
      if (literal !== relative(agent.root, canonical)) {
        throw new Error('Agent link changed before commit')
      }
      target = literal.split(sep).join('/')
    }
    result.push({ path, target, reviewedPath: expected?.repoRelativePath })
  }
  return result
}
