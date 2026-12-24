import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  WorkbenchPlacement,
  WorkbenchSkill
} from '../../shared/multihost-skills/workbench-contract'
import { summarizeSkillMarkdown } from '../../shared/skills/discovery/skill-metadata'
import { disabledRoot, parkedPath, selectedAgent, type Roots } from './workbench-roots'
import { readHostPackage } from './workbench-windows-modes'

async function identity(path: string) {
  const stat = await lstat(path, { bigint: true })
  return [stat.dev, stat.ino, stat.birthtimeNs, stat.ctimeNs].join(':')
}

async function describe(roots: Roots, name: string, path: string, target: string) {
  const packet = await readHostPackage(roots.state, path, name, undefined, target)
  if (!packet.version) {
    throw new Error('Skill package is missing')
  }
  const md = packet.files.find((file) => file.path === 'SKILL.md')
  return {
    version: packet.version,
    id: await identity(path),
    description: md?.encoding === 'utf8' ? summarizeSkillMarkdown(md.content).description : null,
    updatedAt: packet.updatedAt,
    fileCount: packet.files.length
  }
}

export async function reviewToggle(
  roots: Roots,
  name: string,
  placement: WorkbenchPlacement,
  load = describe
) {
  const { agent, path, state } = placement
  const copy = state === 'copy' || state === 'disabled-copy'
  const target = copy ? path : join(roots.root, name)
  const source = state === 'disabled-copy' ? parkedPath(selectedAgent(roots, agent), name) : target
  const summary = await load(roots, name, source, target)
  const linkId = state === 'linked' ? await identity(path) : null
  const token = createHash('sha256')
    .update(JSON.stringify([agent, path, state, linkId, source, summary.id, summary.version]))
    .digest('hex')
  return { summary, token }
}

export async function reviewInventoryRow(roots: Roots, row: WorkbenchSkill) {
  const { name, canonical, sharedEnabled } = row
  const path = join(roots.root, name)
  // Keep only metadata. Many placements can refer to one large package.
  const packages = new Map<string, ReturnType<typeof describe>>()
  const load: typeof describe = (host, skill, source, target) => {
    let result = packages.get(source)
    if (!result) {
      result = describe(host, skill, source, target)
      packages.set(source, result)
    }
    return result
  }
  let firstCopy, firstDisabled, copyFailure
  for (const p of row.placements) {
    const independent = p.state === 'copy' || p.state === 'disabled-copy'
    if (!independent && (!canonical || (p.state !== 'linked' && p.state !== 'absent'))) {
      continue
    }
    try {
      const { summary, token } = await reviewToggle(roots, name, p, load)
      if (!p.parkedConflict) {
        p.toggleToken = token
      }
      if (p.state === 'copy') {
        firstCopy ??= summary
      } else if (p.state === 'disabled-copy') {
        firstDisabled ??= summary
      }
    } catch (error) {
      if (independent) {
        copyFailure ??= error
      }
      p.error = String(error)
    }
  }
  const parked = sharedEnabled === false
  const summary =
    canonical || parked
      ? await load(roots, name, parked ? join(disabledRoot(roots), name) : path, path)
      : (firstCopy ?? firstDisabled)
  if (summary) {
    row.description = summary.description
    row.version = canonical ? summary.version : null
    if (parked) {
      row.parkedVersion = summary.version
    }
    row.updatedAt = summary.updatedAt
    row.fileCount = summary.fileCount
  } else if (copyFailure) {
    throw copyFailure
  }
}
