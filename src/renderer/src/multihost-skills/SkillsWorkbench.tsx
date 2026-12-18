import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, GitPullRequest, History, Plus, RefreshCw, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { useTranslate } from '@/i18n/use-translate'
import { hasVisibleOverlay } from '@/lib/overlay-interaction/visible-overlay'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { WorkbenchScope } from '../../../shared/multihost-skills/workbench-contract'
import { callSkillHost, useSkillHosts } from './skill-host-client'
import {
  canRead,
  failureText,
  InventoryObserver,
  useInventoryLookup,
  locationKey,
  packageKey,
  useWorkbenchState,
  writeWorkbenchState,
  type SkillLocation
} from './skill-workbench-state'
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
    hosts = useSkillHosts(),
    activeWorkspace = useAppStoreKey('activeWorktreeId')
  const [scope, setScope] = useWorkbenchState<WorkbenchScope>('scope', 'global')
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
    [dialog, setDialog] = useState<'new' | 'history' | 'commit' | null>(null)
  const [newName, setNewName] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [expanded, setExpanded] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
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
  const chosenName = names.includes(selection.name) ? selection.name : (names[0] ?? '')
  const selected = { ...selection, name: chosenName }
  const selectedLocation = locations.find((l) => l.host.id === selected.hostId) ?? base
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.isComposing || hasVisibleOverlay()) {
        return
      }
      const input =
        e.target instanceof HTMLElement &&
        !!e.target.closest('input,textarea,select,[contenteditable=true]')
      if ((e.key === '/' && !input) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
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
  function openDialog(value: typeof dialog) {
    setError('')
    setDialog(value)
  }
  async function create() {
    if (!selectedLocation || !newName.trim()) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const name = newName.trim(),
        loc = selectedLocation
      const file = {
        path: 'SKILL.md',
        encoding: 'utf8' as const,
        content: [
          '---',
          `name: ${JSON.stringify(name)}`,
          'description: ""',
          '---',
          '',
          `# ${name}`,
          ''
        ].join('\n'),
        executable: false
      }
      await callSkillHost(
        loc.host,
        { scope, action: 'apply', name, expectedVersion: null, files: [file] },
        loc.workspaceId
      )
      setSelection({ name, tab: 'edit', hostId: loc.host.id })
      writeWorkbenchState(`path${packageKey(loc, name)}`, 'SKILL.md')
      setNewName('')
      setDialog(null)
      refresh()
    } catch (e) {
      setError(failureText(e))
    }
    setBusy(false)
  }
  const pendingTargets = syncTargets(base, locations, inventoryFor)
  const ready =
    selectedLocation && canRead(selectedLocation) && selectedLocation.host.workbenchSupported
  const inspector =
    base && chosenName ? (
      <SkillInspector
        key={packageKey(selectedLocation, chosenName)}
        selection={selected}
        locations={locations}
        base={base}
        select={setSelection}
        revision={revision}
        refresh={refresh}
        plan={plan}
        expanded={expanded}
        onExpand={() => setExpanded(!expanded)}
      />
    ) : (
      <p className="m-auto p-4 text-sm text-muted-foreground">
        {t('multihostSkills.selectSkill', 'Select a skill to inspect its package.')}
      </p>
    )
  return (
    <main
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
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
          <Button size="xs" variant="outline" disabled={!ready} onClick={() => openDialog('new')}>
            <Plus />
            {t('multihostSkills.newSkill', 'New skill')}
          </Button>
          <Button size="xs" onClick={() => plan(pendingTargets)}>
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
            onClick={() => setSelection({ ...selected, tab: 'diff', diff: 'head' })}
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
        (expanded ? (
          inspector
        ) : (
          <WorkbenchSplit
            id="main"
            label={t('multihostSkills.resizeMatrix', 'Resize host matrix and inspector')}
            initial={0.4}
            left={
              <SkillMatrix
                locations={locations}
                base={base}
                selection={selected}
                select={setSelection}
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
          current={locations}
          onClose={() => plan(null)}
          onApplied={refresh}
        />
      )}
      {dialog === 'history' && selectedLocation && (
        <SkillHistory
          targets={historyTargets}
          preferred={packageKey(selectedLocation, chosenName)}
          revision={revision}
          refresh={refresh}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'commit' && selectedLocation && (
        <SkillCommitDialog
          key={locationKey(selectedLocation)}
          location={selectedLocation}
          name={chosenName}
          onClose={() => setDialog(null)}
          refresh={refresh}
        />
      )}
      {dialog === 'new' && selectedLocation && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v && !busy) {
              setDialog(null)
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('multihostSkills.newSkill', 'New skill')}</DialogTitle>
              <DialogDescription>
                {selectedLocation.host.label} · {inventoryFor(selectedLocation).data?.root}
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void create()
              }}
              className="grid gap-3"
            >
              <label className="grid gap-1 text-sm">
                {t('multihostSkills.packageName', 'Package name')}
                <Input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  disabled={busy}
                />
              </label>
              {error && (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setDialog(null)}
                  disabled={busy}
                >
                  {t('multihostSkills.cancel', 'Cancel')}
                </Button>
                <Button disabled={!ready || busy || !newName.trim()}>
                  {t('multihostSkills.create', 'Create and edit')}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </main>
  )
}
