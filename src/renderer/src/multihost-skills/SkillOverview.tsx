import { useIntlLocale } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { syncTargets } from './skill-sync-targets'
import { inventoryReady, useInventoryLookup } from './skill-workbench-state'
import type { SkillInspection } from './use-skill-inspection'
export function SkillOverview({ model }: { model: SkillInspection }) {
  const locale = useIntlLocale()
  const inventoryFor = useInventoryLookup()
  const {
    t,
    name,
    location,
    skill,
    setOtherId,
    busy,
    canManage,
    managed,
    inventory,
    work,
    toggle,
    tabs,
    placementLabels,
    locations,
    base,
    plan
  } = model
  const targets = syncTargets(base, locations, inventoryFor).filter((item) => item.name === name)
  const disabled = skill?.sharedEnabled === false
  const packageToggle = managed && !!(skill?.version || skill?.parkedVersion) && !skill?.error
  const conflict = (path: string) => (
    <p className="break-all text-xs text-status-warning">
      {t(
        'multihostSkills.parkedConflict',
        'A disabled copy with this name already exists at {{path}}. Both copies are preserved.',
        { path }
      )}
    </p>
  )
  const placements = [...(skill?.placements ?? [])].sort((a, b) => priority(a) - priority(b))
  const sharedAgents = placements.filter((p) => p.state === 'shared' && !p.runtime && !p.error)
  function priority(p: (typeof placements)[number]): number {
    if (p.runtime && p.runtime.state !== 'unknown') {
      return 0
    }
    if (p.state === 'linked' || p.state === 'copy' || p.state === 'disabled-copy') {
      return 1
    }
    if (p.state === 'shared' || p.state === 'external') {
      return 2
    }
    return 3
  }
  return (
    <div className="scrollbar-sleek flex min-h-0 flex-col gap-4 overflow-auto p-3">
      <div className="flex flex-wrap items-center gap-2">
        {packageToggle && (
          <Button
            size="xs"
            variant="outline"
            disabled={!canManage || busy || !!model.draft || !!skill?.parkedConflict}
            onClick={() => toggle()}
          >
            {disabled
              ? t('multihostSkills.enablePackage', 'Enable shared package')
              : t('multihostSkills.disablePackage', 'Disable shared package')}
          </Button>
        )}
        <Button
          size="xs"
          variant="outline"
          disabled={
            !skill ||
            (model.independent ? model.independent.state !== 'copy' : disabled || !!skill.error) ||
            !location.host.workbenchSupported
          }
          onClick={() => work({ tab: 'edit' })}
        >
          {t('multihostSkills.editFiles', 'Edit package files')}
        </Button>
        <Button
          size="xs"
          disabled={
            !targets.length ||
            !inventoryReady(base, inventoryFor(base)) ||
            targets.some((item) => !inventoryReady(item.location, inventoryFor(item.location)))
          }
          onClick={() => plan(targets)}
        >
          {t('multihostSkills.align', 'Align to baseline…')}
        </Button>
      </div>
      {skill?.parkedConflict && conflict(skill.parkedConflict)}
      {packageToggle && (
        <p className="text-xs text-muted-foreground">
          {disabled
            ? t(
                'multihostSkills.disabledHint',
                'The shared package is outside the discovery directory. Independent copies are unchanged.'
              )
            : t(
                'multihostSkills.disableHint',
                'Disabling moves the shared package out of the discovery directory on this host. Enable it to restore it. Independent copies stay in place.'
              )}
        </p>
      )}
      {skill?.description && (
        <p className="line-clamp-3 shrink-0 text-sm" title={skill.description}>
          {skill.description}
        </p>
      )}
      <div className="divide-y rounded-md border">
        {locations.map((l) => {
          const inv = inventoryFor(l),
            s = inv.data?.skills.find((s) => s.name === name)
          return (
            <div key={l.host.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
              <strong>{l.host.label}</strong>
              <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
                {s?.sharedEnabled === false
                  ? t('multihostSkills.disabled', 'Disabled')
                  : (s?.version?.slice(0, 10) ??
                    (s?.problem === 'link'
                      ? t('multihostSkills.linkedEntry', 'External link')
                      : s?.error
                        ? t('multihostSkills.unreadable', 'Cannot read')
                        : !l.host.workbenchSupported && s
                          ? t('multihostSkills.readOnly', 'Read-only')
                          : !inv.data || inv.error
                            ? t('multihostSkills.unknown', 'Unknown')
                            : s
                              ? t('multihostSkills.copy', 'Independent copy')
                              : t('multihostSkills.absent', 'Absent')))}
              </span>
              {s && (
                <span>
                  {t('multihostSkills.fileCount', '{{count}} files', { count: s.fileCount })}
                </span>
              )}
              {s?.updatedAt && <span>{new Date(s.updatedAt).toLocaleDateString(locale)}</span>}
              <Button
                size="xs"
                variant="ghost"
                disabled={
                  !s || !!s.error || s.sharedEnabled === false || !l.host.workbenchSupported
                }
                onClick={() => work({ tab: 'edit', hostId: l.host.id, editAgent: undefined })}
              >
                {tabs.edit}
              </Button>
              {l.host.id !== base.host.id && (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={
                    !s?.version ||
                    !inventoryFor(base).data?.skills.some(
                      (row) => row.name === name && row.version
                    ) ||
                    !l.host.workbenchSupported ||
                    !base.host.workbenchSupported
                  }
                  onClick={() => {
                    setOtherId(base.host.id)
                    work({ tab: 'diff', diff: 'host', hostId: l.host.id, editAgent: undefined })
                  }}
                >
                  {tabs.diff}
                </Button>
              )}
            </div>
          )
        })}
      </div>
      <section className="shrink-0">
        <h3 className="mb-2 text-xs font-semibold">
          {t('multihostSkills.agentLinks', 'Agent links')} · {location.host.label}
        </h3>
        <p className="mb-2 text-xs text-muted-foreground">
          {t(
            'multihostSkills.agentHelp',
            'Agent reports confirm availability for this directory. Other rows describe files and links only.'
          )}
        </p>
        {skill && !managed && location.host.workbenchSupported && (
          <p className="mb-2 text-xs text-muted-foreground">
            {t(
              'multihostSkills.upgradeToggle',
              'Update Orca on this host to safely change Agent settings.'
            )}
          </p>
        )}
        {!placements.length && (
          <p className="text-xs">
            {inventory.error ||
              t('multihostSkills.noPlacements', 'No Agent locations reported on this host.')}
          </p>
        )}
        <div className="divide-y rounded-md border">
          {placements
            .filter((p) => !sharedAgents.includes(p))
            .map((p) => {
              const native = p.runtime && p.runtime.state !== 'unknown'
              const shared = p.state === 'shared'
              const copy = p.state === 'copy' || p.state === 'disabled-copy'
              const checked = native
                ? p.runtime?.state === 'enabled'
                : p.state === 'copy' || (!disabled && (p.state === 'linked' || shared))
              const locked =
                !canManage ||
                busy ||
                !!model.draft ||
                !!p.error ||
                (!!p.parkedConflict && !native) ||
                (!native &&
                  (!managed ||
                    !p.toggleToken ||
                    shared ||
                    p.state === 'external' ||
                    (!copy && (disabled || !skill?.canonical)) ||
                    !!p.runtime))
              return (
                <div key={p.agent} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                  {p.state !== 'external' && !p.error && (!p.runtime || native) && (
                    <Checkbox
                      aria-label={p.label}
                      checked={checked}
                      disabled={locked}
                      onCheckedChange={() => toggle(p)}
                    />
                  )}
                  <strong>{p.label}</strong>
                  <span>
                    {placementLabels[p.state]}
                    {disabled &&
                      (p.state === 'linked' || shared) &&
                      ` · ${t('multihostSkills.disabled', 'Disabled')}`}
                  </span>
                  {p.runtime && (
                    <span className="text-muted-foreground">
                      {p.runtime.state === 'enabled'
                        ? t('multihostSkills.agentEnabled', 'Available to Agent')
                        : p.runtime.state === 'disabled'
                          ? t('multihostSkills.agentDisabled', 'Disabled in Agent')
                          : p.runtime.reason === 'not-reported'
                            ? t('multihostSkills.notReported', 'Not listed by Agent')
                            : t('multihostSkills.noReport', 'Agent report unavailable')}
                    </span>
                  )}
                  {p.runtime?.reason === 'other-source' && (
                    <span>{t('multihostSkills.otherSource', 'Another copy is enabled')}</span>
                  )}
                  {p.parkedConflict && conflict(p.parkedConflict)}
                  {p.error && <span className="break-all text-destructive">{p.error}</span>}
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-muted-foreground"
                    title={p.path}
                  >
                    {p.path}
                  </span>
                  {copy && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        work({
                          tab: p.state === 'copy' && managed ? 'edit' : 'review',
                          editAgent: p.agent,
                          diff: 'draft'
                        })
                      }
                    >
                      {p.state === 'copy' && managed ? tabs.edit : tabs.review}
                    </Button>
                  )}
                  {copy && skill?.canonical && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        work({ tab: 'diff', diff: 'agent', agent: p.agent, editAgent: undefined })
                      }
                    >
                      {t('multihostSkills.compareCopy', 'Compare copy')}
                    </Button>
                  )}
                </div>
              )
            })}
          {sharedAgents.length > 0 && (
            <div className="space-y-1 px-3 py-2 text-xs">
              <strong>
                {t('multihostSkills.commonAgents', 'Agents that use the shared package setting')}
              </strong>
              <p className="text-muted-foreground">
                {sharedAgents.map((p) => p.label).join(' · ')}
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
