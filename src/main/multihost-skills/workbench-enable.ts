import { unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { WorkbenchRequest } from '../../shared/multihost-skills/workbench-contract'
import { renameSkillPathWithWindowsRetry as move } from '../skills/filesystem/skill-windows-rename-retry'
import {
  disabledRoot,
  parkedPath,
  placement,
  selectedAgent,
  createWorkbenchLink,
  type Roots
} from './workbench-inventory'
import { directory, statIfPresent, readPackage } from './workbench-package'
import { readHostPackage } from './workbench-windows-modes'

export async function hasParkedPackage(roots: Roots, name: string) {
  return (
    (await directory(disabledRoot(roots))) &&
    !!(await statIfPresent(join(disabledRoot(roots), name)))
  )
}

export async function setShared(
  roots: Roots,
  request: Extract<WorkbenchRequest, { action: 'setShared' }>
) {
  const { name, enabled, expectedVersion } = request
  const destination = enabled ? roots.root : disabledRoot(roots)
  const source = join(enabled ? disabledRoot(roots) : roots.root, name)
  const target = join(destination, name)
  await directory(destination, true)
  const before = await readHostPackage(roots.state, source, name, undefined, join(roots.root, name))
  if (before.version !== expectedVersion) {
    throw new Error('Skill version changed; refresh and review the differences again')
  }
  if (await statIfPresent(target)) {
    throw new Error('Another Skill already occupies the destination')
  }
  await move(source, target)
}

export async function toggle(
  roots: Roots,
  request: Extract<WorkbenchRequest, { action: 'toggle' }>
) {
  const { name, enabled } = request
  const agent = selectedAgent(roots, request.agent)
  const p = await placement(roots, agent, name)
  if (p.state === 'shared') {
    throw new Error('The agent uses the canonical skill directory directly')
  }
  if (p.state === 'external') {
    throw new Error('Refusing to change an unrelated agent placement')
  }
  const parked = parkedPath(agent, name)
  if (enabled) {
    if (p.state === 'linked' || p.state === 'copy') {
      return
    }
    await directory(agent.root, true)
    if (p.state === 'disabled-copy') {
      await readPackage(parked, name)
      if (await statIfPresent(p.path)) {
        throw new Error('Agent placement changed')
      }
      await move(parked, p.path)
    } else {
      if (!(await readHostPackage(roots.state, join(roots.root, name), name)).version) {
        throw new Error('Canonical skill is missing')
      }
      await createWorkbenchLink(p.path, join(roots.root, name))
    }
  } else if (p.state === 'linked') {
    await unlink(p.path)
  } else if (p.state === 'copy') {
    await readPackage(p.path, name)
    await directory(dirname(parked), true)
    if (await statIfPresent(parked)) {
      throw new Error('A disabled copy already exists')
    }
    await move(p.path, parked)
  }
}
