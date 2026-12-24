import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { WorkbenchPicker } from './WorkbenchPicker'
import { useSkillInspection, type InspectorProps } from './use-skill-inspection'
import { inspectorTabs } from './skill-inspection-types'
import { SkillFiles } from './SkillFiles'
import { SkillOverview } from './SkillOverview'
export type { Inspection, InspectorTab } from './use-skill-inspection'
export function SkillInspector(props: InspectorProps) {
  const model = useSkillInspection(props)
  const {
    t,
    name,
    tab,
    location,
    draft,
    error,
    notice,
    busy,
    confirmNormalize,
    setConfirmNormalize,
    pkg,
    agent,
    left,
    writeable,
    stale,
    work,
    normalize,
    listHosts,
    tabs,
    expanded,
    onExpand
  } = model
  const { skill, inventory, independent } = model
  const missingSource = props.selection.editAgent && !independent
  const problem =
    missingSource && tab !== 'overview'
      ? t(
          'multihostSkills.missingCopy',
          'The selected Agent copy is unavailable. Choose another package source.'
        )
      : skill?.problem === 'link'
        ? t(
            'multihostSkills.outsidePackage',
            'The shared package is a symbolic link. Manage the original directory at its source.'
          )
        : skill?.problem === 'unsupported'
          ? t(
              'multihostSkills.containsLink',
              'This package contains an unsupported file or link. Editing it here could lose files.'
            )
          : skill?.error
  const noFiles = !pkg.data?.files.length && !draft && !pkg.pending
  const reason =
    problem ||
    (skill?.sharedEnabled === false
      ? t('multihostSkills.restoreFirst', 'Enable the shared package in Overview to edit it.')
      : !location.host.workbenchSupported
        ? t(
            'multihostSkills.upgrade',
            'Read-only inventory. Update Orca on this host to manage packages.'
          )
        : !location.host.reachable
          ? t('multihostSkills.noCache', 'Offline · no cached inventory')
          : inventory.error ||
            pkg.error ||
            (location.scope === 'project' && !location.workspaceId
              ? t('multihostSkills.pickWorkspace', 'Select a workspace on this host.')
              : t(
                  'multihostSkills.noPackage',
                  'No readable package on this host. Choose a host that has this Skill.'
                )))
  return (
    <section
      className="flex min-h-0 flex-1 flex-col"
      aria-label={t('multihostSkills.inspector', 'Skill inspector')}
    >
      <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <strong className="min-w-0 flex-1 truncate text-sm">{name}</strong>
        <WorkbenchPicker
          label={t('multihostSkills.copyHost', 'Package host')}
          value={location.host.id}
          options={listHosts}
          onChange={(hostId) => work({ hostId })}
        />
        {(model.forked.length > 0 || missingSource) && tab !== 'overview' && (
          <WorkbenchPicker
            label={t('multihostSkills.packageSource', 'Package source')}
            value={missingSource ? '' : (independent?.agent ?? 'canonical')}
            disabled={busy}
            options={[
              ...(skill?.canonical
                ? [{ value: 'canonical', label: t('multihostSkills.canonical', 'Shared package') }]
                : []),
              ...model.forked.map((p) => ({ value: p.agent, label: p.label }))
            ]}
            onChange={(v) => work({ editAgent: v === 'canonical' ? undefined : v, diff: 'draft' })}
          />
        )}
        <Button size="xs" variant="ghost" onClick={onExpand}>
          {expanded
            ? t('multihostSkills.showMatrix', 'Show matrix')
            : t('multihostSkills.expand', 'Expand')}
        </Button>
      </header>
      <Tabs
        value={tab}
        onValueChange={(value) => {
          const tab = inspectorTabs.find((item) => item === value)
          if (tab) {
            work({ tab })
          }
        }}
      >
        <TabsList variant="line" size="sm" className="mx-2">
          {inspectorTabs.map((k) => (
            <TabsTrigger key={k} value={k}>
              {tabs[k]}
              {k === 'edit' && draft ? ' •' : ''}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div aria-live="polite" className="px-3 text-xs">
        {independent && tab !== 'overview' && (
          <p className="py-1 text-muted-foreground">
            {independent.label} · {model.placementLabels[independent.state]}
          </p>
        )}
        {tab === 'overview' && problem && (
          <p className="break-words py-1 text-status-warning">{problem}</p>
        )}
        {(error || pkg.error || left.error) && (
          <p role="alert" className="break-words py-1 text-destructive">
            {error || pkg.error || left.error}
          </p>
        )}
        {model.volatileDraft && (
          <p role="alert" className="text-destructive">
            {t(
              'multihostSkills.draftStorageUnavailable',
              'This draft is only in memory. Save it to the host before closing or reloading this window.'
            )}
          </p>
        )}
        {notice && <p>{notice}</p>}
        {stale && (
          <p role="alert">
            {t(
              'multihostSkills.staleDraft',
              'The host package changed. Your draft is retained. Compare the draft before replacing its base.'
            )}
          </p>
        )}
        {!location.host.reachable && (
          <p>{t('multihostSkills.offlineView', 'Offline · last read, read-only')}</p>
        )}
      </div>
      {tab === 'overview' ? (
        <SkillOverview model={model} />
      ) : !skill && inventory.pending ? (
        <p role="status" className="p-3 text-xs text-muted-foreground">
          {t('multihostSkills.loading', 'Loading…')}
        </p>
      ) : (noFiles && tab !== 'diff') || missingSource ? (
        <div className="scrollbar-sleek flex flex-col items-start gap-3 overflow-auto p-3 text-sm">
          <p className="break-words">{reason}</p>
          {model.locations
            .filter(
              (l) =>
                l.host.id !== location.host.id &&
                l.host.reachable &&
                l.host.workbenchSupported &&
                model
                  .inventoryFor(l)
                  .data?.skills.some((s) => s.name === name && s.version && !s.error)
            )
            .map((l) => (
              <Button
                key={l.host.id}
                size="xs"
                variant="outline"
                onClick={() => work({ hostId: l.host.id })}
              >
                {t('multihostSkills.openOn', 'Open on {{host}}', { host: l.host.label })}
              </Button>
            ))}
          <Button size="xs" variant="outline" onClick={() => work({ tab: 'overview' })}>
            {tabs.overview}
          </Button>
        </div>
      ) : pkg.pending && !pkg.data ? (
        <p role="status" className="p-3 text-xs text-muted-foreground">
          {t('multihostSkills.loading', 'Loading…')}
        </p>
      ) : (
        <SkillFiles model={model} />
      )}
      {confirmNormalize && (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o && !busy) {
              setConfirmNormalize(false)
            }
          }}
        >
          <DialogContent surface="security">
            <DialogHeader>
              <DialogTitle>{t('multihostSkills.normalize', 'Replace copy with link…')}</DialogTitle>
              <DialogDescription>
                {t(
                  'multihostSkills.normalizeHelp',
                  'A snapshot preserves the independent copy. This agent will read the canonical package.'
                )}
              </DialogDescription>
            </DialogHeader>
            <code>{agent?.path}</code>
            {error && <p role="alert">{error}</p>}
            <DialogFooter>
              <Button variant="ghost" onClick={() => setConfirmNormalize(false)} disabled={busy}>
                {t('multihostSkills.cancel', 'Cancel')}
              </Button>
              <Button disabled={!writeable || busy || !left.ready} onClick={normalize}>
                {t('multihostSkills.replaceLink', 'Replace with link')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  )
}
