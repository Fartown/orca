import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import type { WorkbenchScope } from '../../../shared/multihost-skills/workbench-contract'
import {
  useInventoryLookup,
  canRead,
  locationKey,
  type SkillLocation
} from './skill-workbench-state'
import { WorkbenchPicker } from './WorkbenchPicker'
export function SkillHostStrip({
  locations,
  base,
  scope,
  workspaces,
  setWorkspaces,
  setBaseId
}: {
  locations: SkillLocation[]
  base: SkillLocation | undefined
  scope: WorkbenchScope
  workspaces: Record<string, string>
  setWorkspaces: (w: Record<string, string>) => void
  setBaseId: (id: string) => void
}) {
  const inventoryFor = useInventoryLookup()
  const locale = useIntlLocale()
  const t = useTranslate()
  return (
    <>
      {' '}
      <section className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs">
        <span className="font-medium">{t('multihostSkills.hosts', 'Hosts')}</span>
        {locations.map((l) => {
          const inv = inventoryFor(l)
          return (
            <div
              key={l.host.id}
              className="flex max-w-full items-center gap-1 rounded-md border border-border px-2 py-1"
            >
              <span className="truncate">{l.host.label}</span>
              <span className="text-muted-foreground">
                {!l.host.reachable
                  ? t('multihostSkills.offline', 'Offline')
                  : inv.pending
                    ? t('multihostSkills.loading', 'Loading…')
                    : t('multihostSkills.online', 'Online')}
              </span>
              {scope === 'project' && (
                <WorkbenchPicker
                  label={t('multihostSkills.workspaceOn', 'Workspace on {{host}}', {
                    host: l.host.label
                  })}
                  value={l.workspaceId ?? ''}
                  options={l.host.workspaces.map((w) => ({
                    value: w.id,
                    label: `${w.label} · ${w.path}`
                  }))}
                  onChange={(id) =>
                    setWorkspaces({
                      ...workspaces,
                      [locationKey({ host: l.host, scope: 'global' })]: id
                    })
                  }
                />
              )}
            </div>
          )
        })}
        {base && (
          <label className="ml-auto flex items-center gap-1.5">
            {t('multihostSkills.baseline', 'Baseline')}
            <WorkbenchPicker
              label={t('multihostSkills.baseline', 'Baseline')}
              value={base.host.id}
              options={locations.map((l) => ({
                value: l.host.id,
                label: l.host.label,
                disabled: !canRead(l) || !l.host.workbenchSupported
              }))}
              onChange={setBaseId}
            />
          </label>
        )}
      </section>
      {locations.map((l) => {
        const inv = inventoryFor(l)
        const reason = !l.host.reachable
          ? inv.readAt
            ? t('multihostSkills.lastRead', 'Offline · last read {{time}}', {
                time: new Date(inv.readAt).toLocaleString(locale)
              })
            : t('multihostSkills.noCache', 'Offline · no cached inventory')
          : !l.host.workbenchSupported
            ? t(
                'multihostSkills.upgrade',
                'Read-only inventory. Update Orca on this host to manage packages.'
              )
            : scope === 'project' && !l.workspaceId
              ? t('multihostSkills.pickWorkspace', 'Select a workspace on this host.')
              : inv.error
        const warning = inv.data?.warnings?.join(' · ')
        return reason || warning ? (
          <p key={l.host.id} className="border-b px-4 py-1 text-xs text-muted-foreground">
            {l.host.label} · {reason ?? warning}
          </p>
        ) : null
      })}
    </>
  )
}
