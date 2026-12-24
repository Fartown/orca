import { Ellipsis, Search, CircleDashed } from 'lucide-react'
import { cellColors, icons, matrixLabels } from './skill-matrix-labels'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkbenchSkill } from '../../../shared/multihost-skills/workbench-contract'
import {
  inventoryReady,
  useInventoryLookup,
  useWorkbenchState,
  type SkillLocation
} from './skill-workbench-state'
import type { Inspection } from './SkillInspector'
import { WorkbenchPicker } from './WorkbenchPicker'
import type { PlanTarget } from './SkillSyncPlan'

import { syncTargets } from './skill-sync-targets'
import { matrixCell, matrixSource } from './skill-matrix-state'
export function SkillMatrix({
  locations,
  base,
  selection,
  select,
  names,
  plan,
  searchRef
}: {
  locations: SkillLocation[]
  base: SkillLocation
  selection: Inspection
  select: (s: Inspection) => void
  names: string[]
  plan: (rows: PlanTarget[]) => void
  searchRef: React.RefObject<HTMLInputElement | null>
}): React.JSX.Element {
  const inventoryFor = useInventoryLookup()
  const t = useTranslate(),
    [query, setQuery] = useWorkbenchState(`search-${base.scope}`, ''),
    [filter, setFilter] = useWorkbenchState(`filter-${base.scope}`, 'all'),
    [agent, setAgent] = useWorkbenchState(`agent-${base.scope}`, 'all')
  const inventories = new Map(
    locations.map((l) => [l.host.id, new Map(inventoryFor(l).data?.skills.map((s) => [s.name, s]))])
  )
  const lookup = (location: SkillLocation, name: string) =>
    inventories.get(location.host.id)?.get(name)
  const baseInventory = inventoryFor(base)
  const currentBase = base.host.reachable && base.host.workbenchSupported && !baseInventory.error
  const baselineFor = (name: string) => (currentBase ? lookup(base, name) : undefined)
  const cell = (
    loc: SkillLocation,
    skill: WorkbenchSkill | undefined,
    baseline: WorkbenchSkill | undefined
  ) => {
    const inv = inventoryFor(loc)
    if (
      loc.host.reachable &&
      !loc.host.workbenchSupported &&
      inv.data &&
      !inv.error &&
      agent === 'all'
    ) {
      return skill ? 'present' : 'missing'
    }
    return matrixCell(
      loc.host.reachable,
      loc.host.workbenchSupported && !!inv.data && !inv.error,
      skill,
      baseline,
      agent
    )
  }
  const preferred = (name: string) => {
    const options = [base, ...locations].filter((l) =>
      filter === 'all'
        ? matrixSource(lookup(l, name), agent).matches
        : cell(l, lookup(l, name), baselineFor(name)) === filter
    )
    return (
      options.find(
        (l) =>
          inventoryReady(l, inventoryFor(l)) &&
          matrixSource(lookup(l, name), agent, filter).editable
      ) ??
      options.find(
        (l) =>
          inventoryReady(l, inventoryFor(l)) &&
          matrixSource(lookup(l, name), agent, filter).readable
      ) ??
      options[0] ??
      base
    )
  }
  const byAgent = new Map<string, string>()
  for (const skills of inventories.values()) {
    for (const s of skills.values()) {
      for (const p of s.placements) {
        byAgent.set(p.agent, p.label)
      }
    }
  }
  const { labels, placementLabel } = matrixLabels(t, agent)
  const planned = syncTargets(base, locations, inventoryFor)
  const matching = names.filter((name) => {
    const copies = locations.flatMap((l) => lookup(l, name) ?? []),
      q = query.trim().toLowerCase()
    return (
      (!q ||
        name.toLowerCase().includes(q) ||
        copies.some((s) => s.description?.toLowerCase().includes(q))) &&
      (agent === 'all' ||
        copies.some((s) => s.placements.some((p) => p.agent === agent && p.state !== 'absent')))
    )
  })
  const filtered = matching.filter(
    (name) =>
      filter === 'all' ||
      locations.some((l) => cell(l, lookup(l, name), baselineFor(name)) === filter)
  )
  const pick = (name: string) => {
    const l = preferred(name)
    select({
      name,
      hostId: l.host.id,
      tab: 'overview',
      editAgent: matrixSource(lookup(l, name), agent, filter).editAgent
    })
  }
  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      aria-label={t('multihostSkills.matrix', 'Host matrix')}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLElement && e.target.closest('input,textarea,[role=combobox]')) {
          return
        }
        const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
        if (!step || !filtered.length) {
          return
        }
        e.preventDefault()
        const i = Math.max(
          0,
          Math.min(filtered.length - 1, filtered.indexOf(selection.name) + step)
        )
        pick(filtered[i])
        e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-skill-row-name]')[i]?.focus()
      }}
    >
      <div className="flex flex-col gap-2 border-b p-3">
        <div className="flex items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <Search className="size-3.5 shrink-0 text-muted-foreground" />
            <Input
              ref={searchRef}
              density="compact"
              className="h-8"
              value={query}
              aria-label={t('multihostSkills.search', 'Search skills')}
              placeholder={t('multihostSkills.searchHint', 'Search names and descriptions…')}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  if (query) {
                    setQuery('')
                  } else {
                    searchRef.current?.blur()
                  }
                }
              }}
            />
          </div>
          <WorkbenchPicker
            label={t('multihostSkills.agentFilter', 'Filter by agent')}
            value={agent}
            options={[
              { value: 'all', label: t('multihostSkills.allAgents', 'All agents') },
              ...Array.from(byAgent, ([value, label]) => ({ value, label }))
            ]}
            onChange={setAgent}
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {(
            [
              'all',
              'changed',
              'missing',
              'fork',
              'same',
              'present',
              'disabled',
              'external',
              'blocked',
              'offline',
              'unknown'
            ] as const
          ).map((k) => (
            <Button
              size="xs"
              key={k}
              variant={filter === k ? 'secondary' : 'ghost'}
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
            >
              {labels[k]}
            </Button>
          ))}
        </div>
      </div>
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-background">
            <tr>
              <th scope="col" className="border-b px-3 py-2 text-left font-medium">
                {t('multihostSkills.skill', 'Skill')}{' '}
                <span className="text-muted-foreground">{filtered.length}</span>
              </th>
              {locations.map((l) => (
                <th
                  scope="col"
                  key={l.host.id}
                  className="max-w-28 truncate border-b px-1 text-center font-medium"
                  title={l.host.label}
                >
                  {l.host.label}
                  {l.host.id === base.host.id && (
                    <span className="block text-2xs text-muted-foreground">
                      {t('multihostSkills.baseline', 'Baseline')}
                    </span>
                  )}
                </th>
              ))}
              <th scope="col" className="w-6 border-b" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((name) => {
              const baseline = baselineFor(name),
                picked = preferred(name),
                copy = lookup(picked, name),
                { editable, readable, editAgent } = matrixSource(copy, agent, filter)
              const targets = planned.filter((target) => target.name === name)
              const actions = [
                {
                  label: t('multihostSkills.editFiles', 'Edit package files'),
                  disabled: !picked.host.workbenchSupported || !editable,
                  run: () => select({ name, hostId: picked.host.id, tab: 'edit', editAgent })
                },
                {
                  label: t('multihostSkills.review', 'Review'),
                  disabled: !picked.host.workbenchSupported || !readable,
                  run: () => select({ name, hostId: picked.host.id, tab: 'review', editAgent })
                },
                {
                  label: t('multihostSkills.align', 'Align to baseline…'),
                  disabled:
                    !inventoryReady(base, baseInventory) ||
                    !baseline?.version ||
                    !targets.length ||
                    targets.some(
                      (row) => !inventoryReady(row.location, inventoryFor(row.location))
                    ),
                  run: () => plan(targets)
                }
              ]
              return (
                <ContextMenu key={name}>
                  <ContextMenuTrigger asChild>
                    <tr
                      className="group border-b border-border/60 hover:bg-accent/60 data-[current=true]:bg-accent"
                      data-current={selection.name === name}
                    >
                      <td className="max-w-52 px-3 py-1.5">
                        <button
                          type="button"
                          data-skill-row-name
                          className="w-full text-left"
                          onClick={() => pick(name)}
                        >
                          <strong className="block truncate font-medium">{name}</strong>
                          {copy?.description && (
                            <span className="block truncate text-2xs text-muted-foreground">
                              {copy.description}
                            </span>
                          )}
                        </button>
                      </td>
                      {locations.map((l) => {
                        const s = lookup(l, name),
                          state = cell(l, s, baseline),
                          detail =
                            state === 'offline' || state === 'unknown' || state === 'blocked'
                              ? undefined
                              : placementLabel(s),
                          Icon = icons[state] ?? CircleDashed
                        return (
                          <td key={l.host.id} className="text-center">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  size={detail ? 'xs' : 'icon-xs'}
                                  variant="ghost-inset"
                                  aria-label={`${name} · ${l.host.label} · ${detail ?? labels[state]}`}
                                  onClick={() =>
                                    select({
                                      name,
                                      hostId: l.host.id,
                                      tab:
                                        (state === 'fork' && s?.canonical) || state === 'changed'
                                          ? 'diff'
                                          : 'overview',
                                      agent: agent === 'all' ? undefined : agent,
                                      editAgent:
                                        state === 'fork' && s?.canonical
                                          ? undefined
                                          : matrixSource(s, agent).editAgent,
                                      diff: state === 'fork' && s?.canonical ? 'agent' : 'host'
                                    })
                                  }
                                >
                                  {detail ?? <Icon className={`size-3.5 ${cellColors[state]}`} />}
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>
                                {l.host.label} · {detail ?? labels[state]}
                              </TooltipContent>
                            </Tooltip>
                          </td>
                        )
                      })}
                      <td className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost-inset"
                              size="icon-xs"
                              aria-label={t('multihostSkills.more', 'More actions')}
                            >
                              <Ellipsis />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            {actions.map((a) => (
                              <DropdownMenuItem
                                key={a.label}
                                disabled={a.disabled}
                                onSelect={a.run}
                              >
                                {a.label}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    {actions.map((a) => (
                      <ContextMenuItem key={a.label} disabled={a.disabled} onSelect={a.run}>
                        {a.label}
                      </ContextMenuItem>
                    ))}
                  </ContextMenuContent>
                </ContextMenu>
              )
            })}
          </tbody>
        </table>
        {!filtered.length && (
          <p className="p-4 text-xs text-muted-foreground">
            {names.length
              ? t('multihostSkills.noMatches', 'No matching skills.')
              : t('multihostSkills.empty', 'No skills in the selected scope.')}
          </p>
        )}
      </div>
    </section>
  )
}
