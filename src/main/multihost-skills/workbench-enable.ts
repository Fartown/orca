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
import { directory, statIfPresent } from './workbench-package'
import { readHostPackage } from './workbench-windows-modes'
import { reviewToggle } from './workbench-placement-review'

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
  const reviewed = request.expectedToken !== undefined
  if (enabled !== (p.state === 'absent' || p.state === 'disabled-copy')) {
    // Legacy callers can repeat an already completed request.
    if (!reviewed) {
      return
    }
    throw new Error('Agent placement changed. Refresh and review it again.')
  }
  if (reviewed || p.state !== 'linked') {
    const { token } = await reviewToggle(roots, name, p)
    if (reviewed && token !== request.expectedToken) {
      throw new Error('Agent placement changed. Refresh and review it again.')
    }
  }
  if (
    reviewed &&
    p.state !== 'disabled-copy' &&
    (await directory(dirname(parked))) &&
    (await statIfPresent(parked))
  ) {
    throw new Error('A disabled copy already exists')
  }
  if (enabled) {
    await directory(agent.root, true)
    if (p.state === 'disabled-copy') {
      if (await statIfPresent(p.path)) {
        throw new Error('Agent placement changed')
      }
      await move(parked, p.path)
    } else {
      await createWorkbenchLink(p.path, join(roots.root, name))
    }
  } else if (p.state === 'linked') {
    await unlink(p.path)
  } else if (p.state === 'copy') {
    await directory(dirname(parked), true)
    if (await statIfPresent(parked)) {
      throw new Error('A disabled copy already exists')
    }
    await move(p.path, parked)
  }
}
