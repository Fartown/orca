import { mkdir, mkdtemp, readlink, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type {
  WorkbenchFile,
  WorkbenchPackage,
  WorkbenchSnapshot
} from '../../shared/multihost-skills/workbench-contract'
import { writeSkillStateFile } from '../skills/transaction-state/skill-install-provenance'
import { renameSkillPathWithWindowsRetry as move } from '../skills/filesystem/skill-windows-rename-retry'
import {
  directory,
  materialize,
  packageVersion,
  readStateJson,
  statIfPresent,
  validateName
} from './workbench-package'
import { stageWindowsModes, readHostPackage } from './workbench-windows-modes'
import { layoutDigest, removeStage, restoreLayout, type PackageLayout } from './workbench-layout'
import {
  createWorkbenchLink,
  matchesSkillLink,
  selectedAgent,
  type Roots
} from './workbench-inventory'
import { snapshot, stateRoot, type SnapshotKind } from './workbench-history'

const journal = lazyZodSchema(() =>
  z.strictObject({
    name: z.string(),
    agent: z.string().optional(),
    stage: z.string().regex(/^\.orca-skill-[a-zA-Z0-9]{6}$/),
    replacement: z.enum(['copy', 'link', 'absent']),
    completed: z.boolean()
  })
)
function entryPath(roots: Roots, name: string, agent?: string) {
  return join(agent ? selectedAgent(roots, agent).root : roots.root, name)
}
export async function pending(roots: Roots) {
  const root = stateRoot(roots)
  return (await directory(root)) && Boolean(await statIfPresent(join(root, 'pending.json')))
}

/** Recovery runs under the scope lock and derives every destination again from registered host roots. */
export async function recover(roots: Roots) {
  if (!(await pending(roots))) {
    return
  }
  const recordPath = join(stateRoot(roots), 'pending.json')
  const record = journal.parse(await readStateJson(recordPath, 4096))
  validateName(record.name)
  const target = entryPath(roots, record.name, record.agent)
  const stage = join(dirname(target), record.stage)
  await directory(dirname(target))
  if (await directory(stage)) {
    const old = join(stage, 'before')
    if (!record.completed && (await statIfPresent(old))) {
      if (!(await statIfPresent(target))) {
        await move(old, target)
      } else if (record.replacement === 'absent' || (await statIfPresent(join(stage, 'after')))) {
        throw new Error(`Skill recovery requires inspection of ${target} and ${old}`)
      }
    }
    await removeStage(stage)
  }
  await rm(recordPath, { force: true })
}

export async function replace(
  roots: Roots,
  options: {
    before: WorkbenchPackage
    beforeKind: SnapshotKind
    beforeLayout: PackageLayout
    afterLayout: PackageLayout
    after: WorkbenchFile[] | null | 'link'
    operation: WorkbenchSnapshot['operation']
    agent?: string
    verify: () => Promise<void>
  }
) {
  const { before, beforeKind, after, agent } = options
  const target = entryPath(roots, before.name, agent)
  await directory(dirname(target), true)
  await directory(stateRoot(roots), true)
  const stage = await mkdtemp(join(dirname(target), '.orca-skill-'))
  const fresh = join(stage, 'after')
  const old = join(stage, 'before')
  const recordPath = join(stateRoot(roots), 'pending.json')
  let journalWritten = false
  let moved = false
  let published = false
  try {
    if (after === 'link') {
      await createWorkbenchLink(fresh, join(roots.root, before.name), target)
    } else if (after) {
      await mkdir(fresh, { mode: 0o700 })
      const reviewedPaths = await materialize(fresh, after)
      await restoreLayout(fresh, after, options.afterLayout, reviewedPaths)
      await stageWindowsModes(roots.state, target, fresh, after)
      // Validate platform mode semantics and the complete staged tree before displacing the original.
      if (
        (await readHostPackage(roots.state, fresh, before.name, undefined, target)).version !==
        packageVersion(after)
      ) {
        throw new Error('Staged package differs from its reviewed version')
      }
    }
    await options.verify()
    await snapshot(roots, before, beforeKind, options.operation, options.beforeLayout, agent)
    await options.verify()
    const change = {
      name: before.name,
      agent,
      stage: basename(stage),
      replacement: after === 'link' ? 'link' : after === null ? 'absent' : 'copy',
      completed: false
    }
    await writeSkillStateFile(recordPath, change)
    journalWritten = true
    await directory(dirname(target))
    if (beforeKind !== 'absent') {
      await move(target, old)
      moved = true
      if (
        beforeKind === 'link' &&
        !matchesSkillLink(dirname(target), join(roots.root, before.name), await readlink(old))
      ) {
        throw new Error('Agent link changed during replacement')
      }
      if (beforeKind === 'copy') {
        const displacedLayout: PackageLayout = []
        const displaced = await readHostPackage(
          roots.state,
          old,
          before.name,
          displacedLayout,
          target
        )
        if (
          displaced.version !== before.version ||
          layoutDigest(displacedLayout) !== layoutDigest(options.beforeLayout)
        ) {
          throw new Error('Skill changed during replacement')
        }
      }
    }
    if (await statIfPresent(target)) {
      throw new Error('Target appeared during replacement')
    }
    if (after !== null) {
      await move(fresh, target)
    }
    published = true
    await writeSkillStateFile(recordPath, { ...change, completed: true })
    await recover(roots)
  } catch (error) {
    if (journalWritten && !published) {
      if (moved && !(await statIfPresent(target))) {
        await move(old, target)
      }
      await recover(roots)
    } else if (!journalWritten) {
      await removeStage(stage)
    }
    throw error
  }
}
