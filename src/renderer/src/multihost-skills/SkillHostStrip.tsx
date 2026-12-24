import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DelayedLoadingStatus } from '@/components/ui/DelayedLoadingStatus'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import type { WorkbenchScope } from '../../../shared/multihost-skills/workbench-contract'
import {
  useInventoryLookup,
  canRead,
  locationKey,
  type Inventory,
  type SkillLocation
} from './skill-workbench-state'
import { WorkbenchPicker } from './WorkbenchPicker'

function InventoryStatus({
  location,
  inventory
}: {
  location: SkillLocation
  inventory: Inventory
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const { host } = location
  const { data, readAt } = inventory
  const error = canRead(location) && inventory.error
  const pending = canRead(location) && inventory.pending
  const missingWorkspace = location.scope === 'project' && !location.workspaceId
  const readOnly = host.reachable && !host.workbenchSupported
  const warnings = data?.warnings ?? []
  const cached = data && (!host.reachable || error || pending)
  const count = t('multihostSkills.skillCount', '{{count}} skills', {
    count: data?.skills.length ?? 0
  })
  const label = error
    ? t('multihostSkills.readFailed', 'Read failed')
    : missingWorkspace
      ? t('multihostSkills.noWorkspace', 'No workspace')
      : !host.reachable
        ? data
          ? t('multihostSkills.cached', 'Cached')
          : t('multihostSkills.noInventory', 'No data')
        : readOnly
          ? t('multihostSkills.readOnly', 'Read-only')
          : warnings.length
            ? t('multihostSkills.warnings', 'Warnings')
            : data
              ? count
              : ''
  return (
    <div className="flex h-6 w-28 shrink-0 items-center" aria-busy={!!pending}>
      {pending && !label ? (
        <DelayedLoadingStatus label={t('multihostSkills.loading', 'Loading…')} />
      ) : label ? (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant={error ? 'destructive-link' : 'ghost-muted'}
              size="xs"
              className="w-full justify-between"
            >
              <span className="truncate">{label}</span>
              <ChevronDown />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72">
            <div className="scrollbar-sleek max-h-64 space-y-1 overflow-auto text-xs break-words">
              <strong>{host.label}</strong>
              {error && <p className="text-destructive">{error}</p>}
              {missingWorkspace && (
                <p>{t('multihostSkills.pickWorkspace', 'Select a workspace on this host.')}</p>
              )}
              {readOnly && (
                <p>
                  {t(
                    'multihostSkills.upgrade',
                    'Read-only inventory. Update Orca on this host to manage packages.'
                  )}
                </p>
              )}
              {!host.reachable && !data && !missingWorkspace && (
                <p>{t('multihostSkills.noCache', 'Offline · no cached inventory')}</p>
              )}
              {data && <p>{count}</p>}
              {readAt && (
                <p>
                  {host.reachable
                    ? t('multihostSkills.readTime', 'Last read {{time}}', {
                        time: new Date(readAt).toLocaleString(locale)
                      })
                    : t('multihostSkills.lastRead', 'Offline · last read {{time}}', {
                        time: new Date(readAt).toLocaleString(locale)
                      })}
                </p>
              )}
              {cached && (
                <p>
                  {t(
                    'multihostSkills.cachedInventory',
                    'Showing the last inventory. Changes are disabled.'
                  )}
                </p>
              )}
              {data?.root && <p className="font-mono">{data.root}</p>}
              {[...new Set(warnings)].map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  )
}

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
  const t = useTranslate()
  return (
    <section className="scrollbar-sleek flex shrink-0 items-center gap-2 overflow-x-auto border-b px-4 py-2 text-xs">
      <span className="font-medium">{t('multihostSkills.hosts', 'Hosts')}</span>
      {locations.map((l) => (
        <div
          key={l.host.id}
          className="flex max-w-full min-w-0 shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1"
        >
          <span className="truncate">{l.host.label}</span>
          <span className="shrink-0 text-muted-foreground">
            {l.host.reachable
              ? t('multihostSkills.online', 'Online')
              : t('multihostSkills.offline', 'Offline')}
          </span>
          <InventoryStatus location={l} inventory={inventoryFor(l)} />
          {scope === 'project' && (
            <div className="min-w-0 max-w-60">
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
            </div>
          )}
        </div>
      ))}
      {base && (
        <label className="ml-auto flex min-w-0 items-center gap-1.5">
          <span className="shrink-0">{t('multihostSkills.baseline', 'Baseline')}</span>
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
  )
}
