import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type {
  WorkbenchFile,
  WorkbenchPlacement
} from '../../../shared/multihost-skills/workbench-contract'
import { callSkillHost } from './skill-host-client'
import {
  canRead,
  failureText,
  useInventoryLookup,
  packageKey,
  readWorkbenchState,
  useSkillPackage,
  useWorkbenchState,
  type FileDraft,
  type FileSource
} from './skill-workbench-state'
import { sameFile } from './skill-file-diff'
import type { Inspection, InspectorProps } from './skill-inspection-types'
export type { Inspection, InspectorTab, InspectorProps } from './skill-inspection-types'
export function useSkillInspection({
  selection,
  locations,
  base,
  select,
  revision,
  refresh,
  plan,
  expanded,
  onExpand
}: InspectorProps) {
  const inventoryFor = useInventoryLookup()
  const t = useTranslate(),
    { name, tab } = selection
  const location = locations.find((l) => l.host.id === selection.hostId) ?? base
  const skill = inventoryFor(location).data?.skills.find((s) => s.name === name)
  const key = packageKey(location, name)
  const [draft, setDraft] = useWorkbenchState<FileDraft | null>(`draft${key}`, null)
  const [selectedFile, setSelectedFile] = useWorkbenchState(`path${key}`, 'SKILL.md')
  const [mode, setMode] = useWorkbenchState('editMode', 'source')
  const [otherId, setOtherId] = useState(''),
    [newPath, setNewPath] = useState(''),
    [adding, setAdding] = useState(false)
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false)
  const [confirmNormalize, setConfirmNormalize] = useState(false)
  const pkg = useSkillPackage(location, name, 'canonical', revision)
  const files = draft?.files ?? pkg.data?.files ?? []
  const diff = selection.diff ?? (location.scope === 'project' ? 'head' : 'host')
  const forked =
    skill?.placements.filter((p) => p.state === 'copy' || p.state === 'disabled-copy') ?? []
  const agent = forked.find((p) => p.agent === selection.agent) ?? forked[0]
  const otherHosts = locations.filter((l) => l.host.id !== location.host.id)
  const other =
    otherHosts.find((l) => l.host.id === otherId) ??
    otherHosts.find((l) => l.host.id === base.host.id) ??
    otherHosts[0]
  const leftLocation = diff === 'host' ? other : location
  const source: FileSource =
    diff === 'head' ? 'head' : diff === 'agent' && agent ? { agent: agent.agent } : 'canonical'
  const readLeft =
    tab === 'diff' &&
    diff !== 'draft' &&
    (diff !== 'agent' || !!agent) &&
    (diff !== 'head' || location.scope === 'project')
  const left = useSkillPackage(readLeft ? leftLocation : undefined, name, source, revision)
  const leftPkg = diff === 'draft' ? pkg.data : left.data
  const paths = [
    ...new Set([
      ...files.map((f) => f.path),
      ...(tab === 'diff' ? (leftPkg?.files ?? []).map((f) => f.path) : [])
    ])
  ].sort()
  const path = paths.includes(selectedFile)
    ? selectedFile
    : paths.includes('SKILL.md')
      ? 'SKILL.md'
      : (paths[0] ?? '')
  const file = files.find((f) => f.path === path)
  const writeable =
    canRead(location) &&
    location.host.workbenchSupported &&
    pkg.ready &&
    !inventoryFor(location).error &&
    !skill?.error
  const stale = draft && pkg.data && draft.expectedVersion !== pkg.data.version
  const work = (patch: Partial<Inspection>) => select({ ...selection, ...patch })
  function editFile(file: WorkbenchFile | undefined, at = path) {
    if (busy || !pkg.data || !writeable || !at) {
      return
    }
    const next = files.filter((f) => f.path !== at)
    if (file) {
      next.push(file)
    }
    next.sort((a, b) => a.path.localeCompare(b.path))
    const clean =
      next.length === pkg.data.files.length &&
      next.every((f) =>
        sameFile(
          f,
          pkg.data?.files.find((old) => old.path === f.path)
        )
      )
    setDraft(
      clean
        ? null
        : { expectedVersion: draft ? draft.expectedVersion : pkg.data.version, files: next }
    )
    setNotice('')
  }
  async function operate(fn: () => Promise<void>) {
    if (busy) {
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await fn()
    } catch (err) {
      setError(failureText(err))
    }
    setBusy(false)
  }
  function save() {
    if (!writeable || !draft || stale) {
      return
    }
    void operate(async () => {
      await callSkillHost(
        location.host,
        {
          scope: location.scope,
          action: 'apply',
          name,
          expectedVersion: draft.expectedVersion,
          files: draft.files
        },
        location.workspaceId
      )
      if (readWorkbenchState<FileDraft | null>(`draft${key}`, null) === draft) {
        setDraft(null)
      }
      setNotice(t('multihostSkills.savedOn', 'Saved on {{host}}', { host: location.host.label }))
      refresh()
    })
  }
  const saveCommand = useEffectEvent(save)
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 's' &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault()
        saveCommand()
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [])
  function toggle(p: WorkbenchPlacement) {
    void operate(async () => {
      await callSkillHost(
        location.host,
        {
          scope: location.scope,
          action: 'toggle',
          name,
          agent: p.agent,
          enabled: p.state === 'absent' || p.state === 'disabled-copy'
        },
        location.workspaceId
      )
      refresh()
    })
  }
  function normalize() {
    if (!agent || !left.data?.version || !pkg.data?.version) {
      return
    }
    const expectedVersion = left.data.version,
      canonicalVersion = pkg.data.version
    void operate(async () => {
      await callSkillHost(
        location.host,
        {
          scope: location.scope,
          action: 'normalize',
          name,
          agent: agent.agent,
          expectedVersion,
          canonicalVersion
        },
        location.workspaceId
      )
      setConfirmNormalize(false)
      work({ tab: 'overview' })
      refresh()
    })
  }
  const listHosts = locations.map((l) => ({ value: l.host.id, label: l.host.label }))
  const tabs = {
    overview: t('multihostSkills.overview', 'Overview'),
    edit: t('multihostSkills.edit', 'Edit'),
    review: t('multihostSkills.review', 'Review'),
    diff: t('multihostSkills.diff', 'Diff')
  }
  const sources = {
    host: t('multihostSkills.crossHost', 'Across hosts'),
    head: t('multihostSkills.gitHead', 'Git HEAD'),
    draft: t('multihostSkills.draft', 'Unsaved draft'),
    agent: t('multihostSkills.agentCopy', 'Agent copy')
  }
  const placementLabels = {
    shared: t('multihostSkills.shared', 'Shared root'),
    linked: t('multihostSkills.linked', 'Linked'),
    copy: t('multihostSkills.copy', 'Independent copy'),
    'disabled-copy': t('multihostSkills.disabledCopy', 'Disabled copy'),
    absent: t('multihostSkills.absent', 'Absent'),
    external: t('multihostSkills.external', 'External link')
  }
  const noteKey = `notes${key}`
  return {
    adding,
    agent,
    base,
    busy,
    confirmNormalize,
    diff,
    draft,
    editFile,
    error,
    expanded,
    file,
    files,
    forked,
    left,
    leftPkg,
    listHosts,
    location,
    locations,
    mode,
    name,
    newPath,
    normalize,
    noteKey,
    notice,
    onExpand,
    other,
    otherHosts,
    path,
    paths,
    pkg,
    placementLabels,
    plan,
    save,
    setAdding,
    setConfirmNormalize,
    setDraft,
    setMode,
    setNewPath,
    setOtherId,
    setSelectedFile,
    skill,
    sources,
    stale,
    t,
    tab,
    tabs,
    toggle,
    work,
    writeable
  }
}
export type SkillInspection = ReturnType<typeof useSkillInspection>
