import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { type Translate, useTranslate } from '@/i18n/use-translate'
import type { WorkbenchPackage } from '../../../shared/multihost-skills/workbench-contract'
import { callSkillHost } from './skill-host-client'
import {
  canRead,
  failureText,
  locationKey,
  packageKey,
  type SkillLocation
} from './skill-workbench-state'
import { changedPaths } from './skill-file-diff'
import { WorkbenchPicker } from './WorkbenchPicker'
import { WorkbenchSplit } from './WorkbenchSplit'
import { SkillDiff } from './SkillDiff'
import { WorkbenchDiffDialogContent } from './WorkbenchDiffDialogContent'

export type PlanTarget = { location: SkillLocation; name: string; source: SkillLocation }
type Entry = PlanTarget & {
  before?: WorkbenchPackage
  after?: WorkbenchPackage
  paths: string[]
  error?: string
  done?: boolean
}
function connected(current: SkillLocation[], where: SkillLocation) {
  return current.find(
    (loc) =>
      locationKey(loc) === locationKey(where) &&
      loc.host.connectionGeneration === where.host.connectionGeneration &&
      canRead(loc) &&
      loc.host.workbenchSupported
  )
}
function readPackage(loc: SkillLocation, name: string) {
  return callSkillHost(loc.host, { scope: loc.scope, action: 'read', name }, loc.workspaceId)
}
async function prepareEntry(
  item: PlanTarget,
  current: SkillLocation[],
  sources: Map<string, Promise<WorkbenchPackage>>,
  t: Translate
): Promise<Entry> {
  const source = connected(current, item.source)
  const dest = connected(current, item.location)
  try {
    if (!source || !dest) {
      throw new Error(t('multihostSkills.contactLost', 'The host is unavailable.'))
    }
    const key = packageKey(source, item.name)
    let snapshot = sources.get(key)
    if (!snapshot) {
      snapshot = readPackage(source, item.name)
      sources.set(key, snapshot)
    }
    const [after, before] = await Promise.all([snapshot, readPackage(dest, item.name)])
    if (!after.version) {
      throw new Error(t('multihostSkills.noSource', 'The source package is missing.'))
    }
    return { ...item, after, before, paths: changedPaths(before.files, after.files) }
  } catch (error) {
    return { ...item, paths: [], error: failureText(error) }
  }
}
async function applyEntry(
  row: Entry,
  live: React.RefObject<SkillLocation[]>,
  t: Translate
): Promise<Entry> {
  if (!row.before || !row.after || row.done || row.error) {
    return row
  }
  try {
    const source = connected(live.current, row.source)
    if (!source || !connected(live.current, row.location)) {
      throw new Error(t('multihostSkills.contactLost', 'The host is unavailable.'))
    }
    const latest = await readPackage(source, row.name)
    if (latest.version !== row.after.version) {
      throw new Error(
        t('multihostSkills.changedSource', 'Source changed. Reopen the plan to review it again.')
      )
    }
    const dest = connected(live.current, row.location)
    if (!dest || !connected(live.current, row.source)) {
      throw new Error(t('multihostSkills.contactLost', 'The host is unavailable.'))
    }
    await callSkillHost(
      dest.host,
      {
        scope: dest.scope,
        action: 'apply',
        name: row.name,
        files: row.after.files,
        expectedVersion: row.before.version
      },
      dest.workspaceId
    )
    return { ...row, done: true }
  } catch (error) {
    return { ...row, error: failureText(error) }
  }
}
export function SkillSyncPlan({
  targets,
  current,
  onClose,
  onApplied
}: {
  targets: PlanTarget[]
  current: SkillLocation[]
  onClose: () => void
  onApplied: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [entries, setEntries] = useState<Entry[]>([]),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false)
  const [checked, setChecked] = useState<number[]>([]),
    [active, setActive] = useState(0),
    [path, setPath] = useState('')
  const live = useRef(current)
  useLayoutEffect(() => {
    live.current = current
    return () => {
      live.current = []
    }
  }, [current])
  useEffect(() => {
    let active = true
    const sources = new Map<string, Promise<WorkbenchPackage>>()
    async function prepare() {
      const output: Entry[] = []
      for (const item of targets) {
        if (!active) {
          return
        }
        output.push(await prepareEntry(item, live.current, sources, t))
        if (active) {
          setEntries([...output])
        }
      }
      if (active) {
        setLoading(false)
      }
    }
    void prepare()
    return () => {
      active = false
    }
  }, [targets, t])
  async function apply() {
    setBusy(true)
    for (const index of checked) {
      const row = entries[index]
      if (!row) {
        continue
      }
      const result = await applyEntry(row, live, t)
      setEntries((all) => all.map((entry, i) => (i === index ? result : entry)))
    }
    setBusy(false)
    setChecked([])
    onApplied()
  }
  const entry = entries[active],
    filePath = entry?.paths.includes(path) ? path : (entry?.paths[0] ?? '')
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <WorkbenchDiffDialogContent surface="security">
        <DialogHeader>
          <DialogTitle>{t('multihostSkills.syncPlan', 'Sync plan')}</DialogTitle>
          <DialogDescription>
            {t(
              'multihostSkills.planHelp',
              'Review each destination, then select the packages to replace. The destination keeps a rollback snapshot.'
            )}
          </DialogDescription>
        </DialogHeader>
        {loading && (
          <p role="status" className="text-xs">
            {t('multihostSkills.preparing', 'Reading packages…')} {entries.length}/{targets.length}
          </p>
        )}
        {entries.some(
          (row) =>
            !row.done && (!connected(current, row.location) || !connected(current, row.source))
        ) && (
          <p role="alert" className="text-xs text-destructive">
            {t(
              'multihostSkills.planUnavailable',
              'A source or destination is unavailable. Sync is paused for affected packages.'
            )}
          </p>
        )}
        {!targets.length ? (
          <p>
            {t('multihostSkills.noTargets', 'No reachable destinations with a different package.')}
          </p>
        ) : (
          <WorkbenchSplit
            id="plan"
            label={t('multihostSkills.resizePlan', 'Resize plan and file diff')}
            initial={0.33}
            left={
              <div className="scrollbar-sleek overflow-auto pr-2">
                {entries.map((row, i) => (
                  <div
                    key={packageKey(row.location, row.name)}
                    className="flex items-center gap-2 border-b py-2"
                  >
                    <Checkbox
                      aria-label={`${row.name} → ${row.location.host.label}`}
                      checked={checked.includes(i)}
                      disabled={
                        busy ||
                        !!row.error ||
                        row.done ||
                        !row.paths.length ||
                        (!checked.includes(i) &&
                          (!connected(current, row.location) || !connected(current, row.source)))
                      }
                      onCheckedChange={(v) =>
                        setChecked((all) => (v === true ? [...all, i] : all.filter((n) => n !== i)))
                      }
                    />
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left text-xs"
                      onClick={() => {
                        setActive(i)
                        setPath('')
                      }}
                    >
                      <strong className="block truncate">{row.name}</strong>
                      {row.source.host.label} → {row.location.host.label}
                      <span className="block text-muted-foreground">
                        {row.done
                          ? t('multihostSkills.applied', 'Applied')
                          : row.error ||
                            t('multihostSkills.changedFiles', 'Changed files: {{count}}', {
                              count: row.paths.length
                            })}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            }
            right={
              <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-3 overflow-auto pl-3">
                {entry?.error && <p role="alert">{entry.error}</p>}
                {entry && filePath && (
                  <>
                    <WorkbenchPicker
                      label={t('multihostSkills.file', 'File')}
                      value={filePath}
                      options={entry.paths.map((value) => ({ value, label: value }))}
                      onChange={setPath}
                    />
                    <SkillDiff
                      key={`${packageKey(entry.location, entry.name)}:${filePath}`}
                      path={filePath}
                      left={entry.before?.files.find((f) => f.path === filePath)}
                      right={entry.after?.files.find((f) => f.path === filePath)}
                      leftLabel={t('multihostSkills.destinationBefore', 'Destination ({{host}})', {
                        host: entry.location.host.label
                      })}
                      rightLabel={t('multihostSkills.destinationAfter', 'After sync ({{host}})', {
                        host: entry.source.host.label
                      })}
                      version={entry.before?.version ?? null}
                    />
                  </>
                )}
              </div>
            }
          />
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t('multihostSkills.close', 'Close')}
          </Button>
          <Button
            disabled={
              busy ||
              loading ||
              !checked.length ||
              checked.some(
                (i) =>
                  !connected(current, entries[i].location) || !connected(current, entries[i].source)
              )
            }
            onClick={() => void apply()}
          >
            {busy
              ? t('multihostSkills.syncing', 'Syncing…')
              : t('multihostSkills.applySelected', 'Apply selected ({{count}})', {
                  count: checked.length
                })}
          </Button>
        </DialogFooter>
      </WorkbenchDiffDialogContent>
    </Dialog>
  )
}
