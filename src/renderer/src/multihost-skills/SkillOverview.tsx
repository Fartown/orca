import { useIntlLocale } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { canRead, useInventoryLookup } from './skill-workbench-state'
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
    writeable,
    work,
    toggle,
    tabs,
    placementLabels,
    locations,
    base,
    plan
  } = model
  return (
    <div className="scrollbar-sleek flex min-h-0 flex-col gap-4 overflow-auto p-3">
      {skill?.description && <p className="text-sm">{skill.description}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="xs" variant="outline" onClick={() => work({ tab: 'edit' })}>
          {t('multihostSkills.editFiles', 'Edit package files')}
        </Button>
        <Button
          size="xs"
          disabled={
            !canRead(base) ||
            !base.host.workbenchSupported ||
            !inventoryFor(base).data?.skills.some((s) => s.name === name && s.canonical)
          }
          onClick={() =>
            plan(
              locations
                .filter((l) => {
                  const inv = inventoryFor(l)
                  return (
                    l.host.id !== base.host.id &&
                    canRead(l) &&
                    l.host.workbenchSupported &&
                    !!inv.data &&
                    !inv.error &&
                    inv.data.skills.find((s) => s.name === name)?.version !==
                      inventoryFor(base).data?.skills.find((s) => s.name === name)?.version
                  )
                })
                .map((l) => ({ source: base, location: l, name }))
            )
          }
        >
          {t('multihostSkills.align', 'Align to baseline…')}
        </Button>
      </div>
      <div className="divide-y rounded-md border">
        {locations.map((l) => {
          const inv = inventoryFor(l),
            s = inv.data?.skills.find((s) => s.name === name)
          return (
            <div key={l.host.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
              <strong>{l.host.label}</strong>
              <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
                {s?.version?.slice(0, 10) ??
                  (!inv.data || inv.error || !l.host.workbenchSupported || s?.error
                    ? t('multihostSkills.unknown', 'Unknown')
                    : s
                      ? t('multihostSkills.copy', 'Independent copy')
                      : t('multihostSkills.absent', 'Absent'))}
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
                disabled={!s || !l.host.workbenchSupported}
                onClick={() => work({ tab: 'edit', hostId: l.host.id })}
              >
                {tabs.edit}
              </Button>
              {l.host.id !== base.host.id && (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={!l.host.workbenchSupported || !base.host.workbenchSupported}
                  onClick={() => {
                    setOtherId(base.host.id)
                    work({ tab: 'diff', diff: 'host', hostId: l.host.id })
                  }}
                >
                  {tabs.diff}
                </Button>
              )}
            </div>
          )
        })}
      </div>
      <section>
        <h3 className="mb-2 text-xs font-semibold">
          {t('multihostSkills.agentLinks', 'Agent links')} · {location.host.label}
        </h3>
        <div className="divide-y rounded-md border">
          {skill?.placements.map((p) => (
            <div key={p.agent} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
              <Checkbox
                aria-label={p.label}
                checked={['linked', 'shared', 'copy'].includes(p.state)}
                disabled={!writeable || busy || p.state === 'shared' || p.state === 'external'}
                onCheckedChange={() => toggle(p)}
              />
              <strong>{p.label}</strong>
              <span>{placementLabels[p.state]}</span>
              <span
                className="min-w-0 flex-1 truncate font-mono text-muted-foreground"
                title={p.path}
              >
                {p.path}
              </span>
              {['copy', 'disabled-copy'].includes(p.state) && (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => work({ tab: 'diff', diff: 'agent', agent: p.agent })}
                >
                  {t('multihostSkills.compareCopy', 'Compare copy')}
                </Button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
