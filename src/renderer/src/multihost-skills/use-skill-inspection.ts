import { inspectionLabels } from './skill-inspection-labels'
import { changeEnabled } from './skill-toggle'
import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type {
  WorkbenchFile,
  WorkbenchPlacement
} from '../../../shared/multihost-skills/workbench-contract'
import { callSkillHost } from './skill-host-client'
import {
  inventoryReady,
  cacheSavedSkillPackage,
  failureText,
  useInventoryLookup,
  packageKey,
  readWorkbenchState,
  useSkillPackage,
  useWorkbenchState,
  useVolatileDraft,
  type FileSource
} from './skill-workbench-state'
import { changeDraftFile, filesWithDraft, type FileDraft } from './skill-file-draft'
import { inspectionSource, type Inspection, type InspectorProps } from './skill-inspection-types'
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
  const inventory = inventoryFor(location)
  const skill = inventory.data?.skills.find((s) => s.name === name)
  const managed = !!inventory.data?.supportsManagement
  const { forked, independent, agent, sourceAgent, readable } = inspectionSource(skill, selection)
  const editSource: FileSource = sourceAgent ? { agent: sourceAgent } : 'canonical'
  const key = packageKey(location, name) + (sourceAgent ? JSON.stringify([sourceAgent]) : '')
  const [draft, setDraft] = useWorkbenchState<FileDraft | null>(`draft${key}`, null)
  const volatileDraft = useVolatileDraft(`draft${key}`)
  const [selectedFile, setSelectedFile] = useWorkbenchState(`path${key}`, 'SKILL.md')
  const [mode, setMode] = useWorkbenchState('editMode', 'source')
  const [otherId, setOtherId] = useState(''),
    [newPath, setNewPath] = useState(''),
    [adding, setAdding] = useState(false)
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState('')
  const pkg = useSkillPackage(
    tab === 'overview' || !readable ? undefined : location,
    name,
    editSource,
    revision
  )
  const files = filesWithDraft(pkg.data?.files ?? [], draft)
  const diff = selection.diff ?? (location.scope === 'project' ? 'head' : 'host')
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
    inventoryReady(location, inventory) &&
    pkg.ready &&
    (independent
      ? managed && independent.state === 'copy'
      : !skill?.error && skill?.sharedEnabled !== false) &&
    !!pkg.data?.version
  const stale = draft && pkg.data && draft.expectedVersion !== pkg.data.version
  const work = (patch: Partial<Inspection>) =>
    select({
      ...selection,
      ...(patch.hostId && patch.hostId !== location.host.id
        ? { editAgent: undefined, agent: undefined }
        : {}),
      ...patch
    })
  function editFile(file: WorkbenchFile | undefined, at = path) {
    if (busy || stale || !pkg.data || !writeable || !at) {
      return
    }
    setDraft(changeDraftFile(pkg.data, draft, at, file))
    setNotice('')
  }
  async function runSave() {
    if (!writeable || !draft || stale || busy) {
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await callSkillHost(
        location.host,
        {
          scope: location.scope,
          action: 'apply',
          ...(independent ? { agent: independent.agent } : {}),
          name,
          expectedVersion: draft.expectedVersion,
          files
        },
        location.workspaceId
      )
      cacheSavedSkillPackage(location, saved, editSource)
      if (readWorkbenchState<FileDraft | null>(`draft${key}`, null) === draft) {
        setDraft(null)
      }
      setNotice(t('multihostSkills.savedOn', 'Saved on {{host}}', { host: location.host.label }))
      refresh()
    } catch (err) {
      setError(failureText(err))
    }
    setBusy(false)
  }
  function save() {
    void runSave()
  }
  const saveCommand = useEffectEvent(save)
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (
        (navigator.userAgent.includes('Mac') ? e.metaKey : e.ctrlKey) &&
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
  const canManage = inventoryReady(location, inventory) && !!skill && !skill.error
  async function runToggle(p?: WorkbenchPlacement) {
    if (busy || !canManage) {
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await changeEnabled(location, skill, managed, t, p)
      refresh()
    } catch (err) {
      setError(failureText(err))
    }
    setBusy(false)
  }
  function toggle(p?: WorkbenchPlacement) {
    void runToggle(p)
  }
  const confirmKey = JSON.stringify([
    key,
    agent?.agent,
    agent?.path,
    agent?.toggleToken,
    left.data?.version,
    pkg.data?.version
  ])
  const confirmNormalize = confirmed === confirmKey && tab === 'diff' && diff === 'agent'
  const setConfirmNormalize = (open: boolean) => setConfirmed(open ? confirmKey : '')
  async function runNormalize() {
    if (
      !confirmNormalize ||
      draft ||
      !writeable ||
      !left.ready ||
      agent?.state !== 'copy' ||
      independent ||
      !left.data?.version ||
      !pkg.data?.version ||
      busy
    ) {
      return
    }
    const expectedVersion = left.data.version,
      canonicalVersion = pkg.data.version
    setBusy(true)
    setError('')
    setNotice('')
    try {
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
    } catch (err) {
      setError(failureText(err))
    }
    setBusy(false)
  }
  function normalize() {
    void runNormalize()
  }
  const listHosts = locations.map((l) => ({ value: l.host.id, label: l.host.label }))
  const { tabs, sources, placementLabels } = inspectionLabels(t)
  const noteKey = `notes${key}`
  return {
    adding,
    canManage,
    managed,
    independent,
    inventory,
    inventoryFor,
    agent,
    base,
    busy,
    confirmNormalize,
    diff,
    draft,
    volatileDraft,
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
