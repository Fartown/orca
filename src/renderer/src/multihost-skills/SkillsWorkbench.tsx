import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, GitPullRequest, History, Plus, RefreshCw, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SkillCreateDialog } from './SkillCreateDialog'
import { Badge } from '@/components/ui/badge'
import { useTranslate } from '@/i18n/use-translate'
import { hasVisibleOverlay } from '@/lib/overlay-interaction/visible-overlay'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { WorkbenchScope } from '../../../shared/multihost-skills/workbench-contract'
import { useSkillHosts } from './skill-host-client'
import {
  canRead,
  InventoryObserver,
  inventoryReady,
  useInventoryLookup,
  locationKey,
  packageKey,
  useWorkbenchState,
  type SkillLocation
} from './skill-workbench-state'
import { bindSelection, resolveSelection } from './skill-selection'
import { SkillMatrix } from './SkillMatrix'
import { SkillInspector, type Inspection } from './SkillInspector'
import { SkillHistory } from './SkillHistory'
import { SkillCommitDialog, SkillCommitButton } from './SkillCommitDialog'
import { SkillSyncPlan, type PlanTarget } from './SkillSyncPlan'
import { syncTargets } from './skill-sync-targets'
import { SkillHostStrip } from './SkillHostStrip'
import { WorkbenchSplit } from './WorkbenchSplit'

export default function SkillsWorkbench({ onBack }: { onBack: () => void }): React.JSX.Element {
  const inventoryFor = useInventoryLookup()
  const t = useTranslate(),
    activeWorkspace = useAppStoreKey('activeWorktreeId')
  const [scope, setScope] = useWorkbenchState<WorkbenchScope>('scope', 'global')
  const hosts = useSkillHosts(scope)
  const [baseId, setBaseId] = useWorkbenchState('base', 'local')
  const [workspaces, setWorkspaces] = useWorkbenchState<Record<string, string>>('workspaces', {})
  const [selection, setSelection] = useWorkbenchState<Inspection>(`selection${scope}`, {
    name: '',
    hostId: baseId,
    tab: 'overview'
  })
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((n) => n + 1), [])
  const [targets, plan] = useState<PlanTarget[] | null>(null),
    [dialog, setDialog] = useState<{
      kind: 'new' | 'history' | 'commit'
      key: string
      name: string
    } | null>(null)
  const [expanded, setExpanded] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const page = useRef<HTMLElement>(null)
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    const root = page.current
    if (!root) {
      return
    }
    const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 760))
    observer.observe(root)
    return () => observer.disconnect()
  }, [])
  const locations: SkillLocation[] = useMemo(
    () =>
      hosts.map((host) => ({
        host,
        scope,
        workspaceId:
          scope === 'global'
            ? undefined
            : (host.workspaces.find(
                (w) => w.id === workspaces[locationKey({ host, scope: 'global' })]
              )?.id ??
              host.workspaces.find((w) => w.id === activeWorkspace)?.id ??
              (host.workspaces.length === 1 ? host.workspaces[0].id : undefined))
      })),
    [hosts, workspaces, scope, activeWorkspace]
  )
  const base = locations.find((l) => l.host.id === baseId) ?? locations[0]
  const names = [
    ...new Set(locations.flatMap((l) => inventoryFor(l).data?.skills.map((s) => s.name) ?? []))
  ].sort((a, b) => a.localeCompare(b))
  const historyTargets = locations.flatMap((location) => {
    if (!canRead(location) || !location.host.workbenchSupported) {
      return []
    }
    const data = inventoryFor(location).data
    return [
      ...new Set([
        ...(data?.historyNames ?? []),
        ...(data?.skills.map((skill) => skill.name) ?? [])
      ])
    ].map((name) => ({ location, name }))
  })
  const { selectedLocation, chosenName, selected, unavailable } = resolveSelection(
    selection,
    locations,
    base,
    names,
    inventoryFor
  )
  function choose(next: Inspection) {
    setSelection(bindSelection(next, locations, inventoryFor))
  }
  const commitLocation =
    dialog?.kind === 'commit' ? locations.find((l) => locationKey(l) === dialog.key) : undefined
  const initialCreateLocation = dialog?.kind === 'new' ? dialog.key : undefined
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        hasVisibleOverlay() ||
        (e.target instanceof Element &&
          e.target.closest('[role=dialog],[role=menu],[role=listbox]'))
      ) {
        return
      }
      const input =
        e.target instanceof HTMLElement &&
        !!e.target.closest('input,textarea,select,[contenteditable=true]')
      if (
        (e.key === '/' && !input) ||
        ((navigator.userAgent.includes('Mac') ? e.metaKey : e.ctrlKey) &&
          e.key.toLowerCase() === 'k')
      ) {
        e.preventDefault()
        setExpanded(false)
        requestAnimationFrame(() => searchRef.current?.focus())
        return
      }
      if (e.key === 'Escape' && !input) {
        e.preventDefault()
        if (expanded) {
          setExpanded(false)
        } else if (selection.tab !== 'overview') {
          setSelection({ ...selection, tab: 'overview' })
        } else {
          onBack()
        }
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [expanded, selection, setSelection, onBack])
  function openDialog(kind: 'new' | 'history' | 'commit') {
    const key = selectedLocation
      ? kind === 'history'
        ? packageKey(selectedLocation, chosenName)
        : locationKey(selectedLocation)
      : ''
    setDialog({ kind, key, name: chosenName })
  }
  const pendingTargets = syncTargets(base, locations, inventoryFor)
  const ready = selectedLocation && inventoryReady(selectedLocation, inventoryFor(selectedLocation))
  const inspector =
    base && chosenName && selectedLocation ? (
      <SkillInspector
        key={JSON.stringify([packageKey(selectedLocation, chosenName), selected.editAgent])}
        selection={selected}
        locations={locations}
        base={base}
        select={choose}
        revision={revision}
        refresh={refresh}
        plan={plan}
        expanded={expanded}
        onExpand={() => setExpanded(!expanded)}
      />
    ) : (
      <p className="m-auto p-4 text-sm text-muted-foreground">
        {unavailable
          ? t(
              'multihostSkills.targetChanged',
              'The selected host or workspace changed. Select a Skill again to continue.'
            )
          : t('multihostSkills.selectSkill', 'Select a skill to inspect its package.')}
      </p>
    )
  return (
    <main
      className="scrollbar-sleek flex min-h-0 min-w-0 flex-1 flex-col overflow-x-auto overflow-y-hidden bg-background text-foreground [&>*]:min-w-80"
      ref={page}
      data-testid="multihost-skills-workbench"
    >
      {locations.map((loc) => (
        <InventoryObserver key={locationKey(loc)} location={loc} revision={revision} />
      ))}
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <Button size="xs" variant="ghost" onClick={onBack}>
          <ArrowLeft />
          {t('multihostSkills.back', 'Skills')}
        </Button>
        <Workflow className="size-4" />
        <h1 className="mr-2 text-sm font-semibold">
          {t('multihostSkills.title', 'Multi-host workbench')}
        </h1>
        <div className="flex rounded-md border p-0.5">
          {(['global', 'project'] as const).map((s) => (
            <Button
              size="xs"
              variant={scope === s ? 'secondary' : 'ghost'}
              aria-pressed={scope === s}
              key={s}
              onClick={() => {
                setExpanded(false)
                setScope(s)
                setDialog(null)
                plan(null)
              }}
            >
              {s === 'global'
                ? t('multihostSkills.global', 'Global skills')
                : t('multihostSkills.project', 'Project skills')}
            </Button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap gap-1.5">
          <Button
            size="xs"
            variant="outline"
            disabled={!locations.some((l) => inventoryReady(l, inventoryFor(l)))}
            onClick={() => openDialog('new')}
          >
            <Plus />
            {t('multihostSkills.newSkill', 'New skill')}
          </Button>
          <Button
            size="xs"
            disabled={
              !pendingTargets.length ||
              !base ||
              !inventoryReady(base, inventoryFor(base)) ||
              pendingTargets.some(
                ({ location }) => !inventoryReady(location, inventoryFor(location))
              )
            }
            onClick={() => plan(pendingTargets)}
          >
            {t('multihostSkills.syncPlan', 'Sync plan')} <span>{pendingTargets.length}</span>
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={!historyTargets.length}
            onClick={() => openDialog('history')}
          >
            <History />
            {t('multihostSkills.history', 'Snapshot history')}
          </Button>
          <Button size="xs" variant="ghost" onClick={refresh}>
            <RefreshCw />
            {t('multihostSkills.refresh', 'Refresh')}
          </Button>
        </div>
      </header>
      <SkillHostStrip
        locations={locations}
        base={base}
        scope={scope}
        workspaces={workspaces}
        setWorkspaces={setWorkspaces}
        setBaseId={setBaseId}
      />
      {scope === 'project' && selectedLocation && (
        <div className="flex items-center gap-2 border-b px-4 py-1.5 text-xs">
          <GitPullRequest className="size-3.5" />
          <span className="truncate font-mono">
            {
              selectedLocation.host.workspaces.find((w) => w.id === selectedLocation.workspaceId)
                ?.path
            }
          </span>
          <Button
            className="ml-auto"
            size="xs"
            variant="ghost"
            disabled={!chosenName || !ready}
            onClick={() => {
              choose({ ...selected, tab: 'diff', diff: 'head', editAgent: undefined })
              if (compact) {
                setExpanded(true)
              }
            }}
          >
            {t('multihostSkills.gitDiff', 'Git diff')}
          </Button>
          <SkillCommitButton
            location={selectedLocation}
            disabled={!ready || !inventoryFor(selectedLocation).data?.reviewedCommitLinks}
            onOpen={() => openDialog('commit')}
          />
        </div>
      )}
      {base &&
        (expanded && !unavailable ? (
          inspector
        ) : (
          <WorkbenchSplit
            single={compact}
            id="main"
            label={t('multihostSkills.resizeMatrix', 'Resize host matrix and inspector')}
            initial={0.4}
            left={
              <SkillMatrix
                locations={locations}
                base={base}
                selection={selected}
                select={(next) => {
                  choose(next)
                  setExpanded(compact)
                }}
                names={names}
                plan={plan}
                searchRef={searchRef}
              />
            }
            right={inspector}
          />
        ))}
      <footer className="flex flex-wrap items-center gap-2 border-t px-3 py-1 text-2xs text-muted-foreground">
        <Badge variant="outline">
          {scope === 'project'
            ? t('multihostSkills.project', 'Project skills')
            : t('multihostSkills.global', 'Global skills')}
        </Badge>
        {t('multihostSkills.skillCount', '{{count}} skills', { count: names.length })} ·{' '}
        {t('multihostSkills.hostCount', '{{count}} hosts', { count: hosts.length })}
        {selectedLocation && (
          <span className="ml-auto truncate font-mono">
            {inventoryFor(selectedLocation).data?.root}
          </span>
        )}
      </footer>
      {targets && (
        <SkillSyncPlan
          targets={targets}
          current={locations.filter((l) => inventoryReady(l, inventoryFor(l)))}
          onClose={() => plan(null)}
          onApplied={refresh}
        />
      )}
      {dialog?.kind === 'history' && (
        <SkillHistory
          targets={historyTargets}
          preferred={dialog.key}
          revision={revision}
          refresh={refresh}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'commit' && commitLocation && (
        <SkillCommitDialog
          key={dialog.key}
          location={commitLocation}
          name={dialog.name}
          onClose={() => setDialog(null)}
          refresh={refresh}
        />
      )}
      {initialCreateLocation !== undefined && (
        <SkillCreateDialog
          locations={locations}
          initialLocation={initialCreateLocation}
          compact={compact}
          setSelection={choose}
          setExpanded={setExpanded}
          close={() => setDialog(null)}
          refresh={refresh}
        />
      )}
    </main>
  )
}
