import { unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  WorkbenchRequest,
  WorkbenchResults
} from '../../shared/multihost-skills/workbench-contract'
import { WorkbenchRequestSchema } from '../../shared/multihost-skills/workbench-contract'
import {
  acquireSkillInstallLock,
  skillInstallLockPath
} from '../skills/transaction-state/skill-install-lock'
import { renameSkillPathWithWindowsRetry as move } from '../skills/filesystem/skill-windows-rename-retry'
import {
  listWorkbench,
  parkedPath,
  placement,
  selectedAgent,
  createWorkbenchLink,
  workbenchRoots,
  type HostContext,
  type Roots
} from './workbench-inventory'
import {
  directory,
  packageVersion,
  readPackage,
  statIfPresent,
  validateName
} from './workbench-package'
import { readHostPackage } from './workbench-windows-modes'
import { layoutDigest, type PackageLayout } from './workbench-layout'
import { history, missingHistoryNames, snapshotPackage } from './workbench-history'
import { recover, replace } from './workbench-replacement'
import { readSelectedCommitLinks } from './workbench-commit-links'
import { readWorkbenchHead } from './workbench-git-read'
import { commitWorkbenchSkills, type ReviewedSkill } from './workbench-git'

function expectVersion(actual: string | null, expected: string | null) {
  if (actual !== expected) {
    throw new Error('Skill version changed; refresh and review the differences again')
  }
}

async function current(roots: Roots, name: string, agent?: string, layout?: PackageLayout) {
  const canonical = join(roots.root, name)
  if (!agent) {
    const pkg = await readHostPackage(roots.state, canonical, name, layout)
    return { pkg, kind: pkg.version === null ? ('absent' as const) : ('copy' as const) }
  }
  const root = selectedAgent(roots, agent)
  const p = await placement(roots, root, name)
  switch (p.state) {
    case 'shared':
    case 'linked':
      return {
        pkg: await readHostPackage(roots.state, canonical, name, layout),
        kind: p.state === 'shared' ? ('shared' as const) : ('link' as const)
      }
    case 'copy':
      return {
        pkg: await readHostPackage(roots.state, p.path, name, layout),
        kind: 'copy' as const
      }
    case 'disabled-copy':
      return {
        pkg: await readHostPackage(roots.state, parkedPath(root, name), name, layout, p.path),
        kind: 'parked' as const
      }
    case 'absent':
      return { pkg: { name, version: null, files: [] }, kind: 'absent' as const }
    case 'external':
      throw new Error('Agent placement points outside the canonical skill')
  }
}

async function update(
  roots: Roots,
  request: Extract<WorkbenchRequest, { action: 'apply' | 'normalize' | 'rollback' }>
) {
  const { name, action } = request
  const saved = action === 'rollback' ? await snapshotPackage(roots, name, request.snapshot) : null
  const agent = action === 'normalize' ? request.agent : saved?.record.agent
  const beforeLayout: PackageLayout = []
  const before = await current(roots, name, agent, beforeLayout)
  const afterLayout = saved?.layout ?? beforeLayout
  if (before.kind === 'shared') {
    throw new Error('The agent uses the canonical skill directory directly')
  }
  if (before.kind === 'parked') {
    throw new Error('Enable the independent copy before replacing it')
  }
  const verify = async () => {
    const now = await current(roots, name, agent)
    expectVersion(now.pkg.version, request.expectedVersion)
    if (now.kind !== before.kind) {
      throw new Error('Agent placement changed')
    }
    if (saved?.record.kind === 'link') {
      expectVersion((await current(roots, name)).pkg.version, saved.record.version)
    }
    if (action === 'normalize') {
      if (now.kind !== 'copy') {
        throw new Error('Only an independent copy can be normalized')
      }
      expectVersion((await current(roots, name)).pkg.version, request.canonicalVersion)
    }
  }
  await verify()
  const after =
    action === 'apply'
      ? request.files
      : action === 'normalize' || saved?.record.kind === 'link'
        ? 'link'
        : saved?.record.kind === 'absent'
          ? null
          : saved!.prior.files
  if (after === 'link' && !(await current(roots, name)).pkg.version) {
    throw new Error('Canonical skill is missing')
  }
  if (
    Array.isArray(after) &&
    before.kind === 'copy' &&
    packageVersion(after) === before.pkg.version &&
    (!saved?.layout || layoutDigest(beforeLayout) === layoutDigest(saved.layout))
  ) {
    return before.pkg
  }
  await replace(roots, {
    before: before.pkg,
    beforeKind: before.kind,
    beforeLayout,
    afterLayout,
    after,
    agent,
    operation: action,
    verify
  })
  return (await current(roots, name, agent)).pkg
}

async function toggle(roots: Roots, request: Extract<WorkbenchRequest, { action: 'toggle' }>) {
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
      if (!(await current(roots, name)).pkg.version) {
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

async function commit(roots: Roots, request: Extract<WorkbenchRequest, { action: 'commit' }>) {
  if (roots.scope !== 'project') {
    throw new Error('A project workspace is required')
  }
  const packages: ReviewedSkill[] = []
  for (const skill of request.skills) {
    const { name, expectedVersion } = skill
    if (packages.some((p) => p.name === name)) {
      throw new Error('Duplicate selected skill')
    }
    const { pkg } = await current(roots, name)
    expectVersion(pkg.version, expectedVersion)
    const links = await readSelectedCommitLinks(roots, skill)
    packages.push({ name, files: pkg.files, links })
  }
  return commitWorkbenchSkills(roots.base, request, packages)
}

async function row(roots: Roots, name: string) {
  const skill = (await listWorkbench(roots, name)).skills.find((skill) => skill.name === name)
  if (!skill) {
    throw new Error('Skill disappeared')
  }
  return skill
}
async function execute(
  roots: Roots,
  request: WorkbenchRequest
): Promise<WorkbenchResults[keyof WorkbenchResults]> {
  switch (request.action) {
    case 'list': {
      const inventory = await listWorkbench(roots)
      const historyNames = await missingHistoryNames(
        roots,
        inventory.skills.map((skill) => skill.name),
        inventory.warnings
      )
      return { ...inventory, historyNames }
    }
    case 'history':
      return history(roots, request.name)
    case 'read': {
      const { name, source } = request
      if (source === 'head') {
        if (roots.scope !== 'project') {
          throw new Error('Git HEAD requires a project')
        }
        return readWorkbenchHead(roots.base, name)
      }
      if (typeof source === 'object' && 'snapshot' in source) {
        return (await snapshotPackage(roots, name, source.snapshot)).prior
      }
      return (await current(roots, name, typeof source === 'object' ? source.agent : undefined)).pkg
    }
    case 'apply':
    case 'rollback':
      return update(roots, request)
    case 'normalize':
      await update(roots, request)
      return row(roots, request.name)
    case 'toggle':
      await toggle(roots, request)
      return row(roots, request.name)
    case 'commit':
      return commit(roots, request)
  }
}

export function runSkillWorkbench<T extends WorkbenchRequest>(
  request: T,
  context: HostContext
): Promise<WorkbenchResults[T['action']]>
export async function runSkillWorkbench(input: WorkbenchRequest, context: HostContext = {}) {
  const request = WorkbenchRequestSchema.parse(input)
  const roots = await workbenchRoots(request.scope, context)
  const names =
    request.action === 'list'
      ? []
      : request.action === 'commit'
        ? request.skills.map((s) => s.name)
        : [request.name]
  for (const name of names) {
    validateName(name)
  }
  const readOnly =
    request.action === 'read' || request.action === 'list' || request.action === 'history'
  // Host readers take the scope lock as well: no list or preview may see the gap between directory renames.
  await directory(join(roots.state, 'locks'), true)
  const releases: (() => Promise<void>)[] = []
  try {
    const installPaths = readOnly
      ? []
      : names.flatMap((name) => [join(roots.installRoot, name), join(roots.root, name)])
    for (const path of [roots.root, ...new Set(installPaths.toSorted())]) {
      releases.push(
        await acquireSkillInstallLock({ path: skillInstallLockPath(roots.state, path) })
      )
    }
    await recover(roots)
    return await execute(roots, request)
  } finally {
    for (const release of releases.toReversed()) {
      await release()
    }
  }
}
