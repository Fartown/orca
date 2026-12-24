import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import type { WorkbenchSnapshot } from '../../../shared/multihost-skills/workbench-contract'
import { callSkillHost } from './skill-host-client'
import {
  canRead,
  inventoryReady,
  useInventoryLookup,
  failureText,
  packageKey,
  useSkillPackage,
  type SkillLocation
} from './skill-workbench-state'
import { WorkbenchPicker } from './WorkbenchPicker'
import { SkillDiff } from './SkillDiff'
import { WorkbenchDiffDialogContent } from './WorkbenchDiffDialogContent'
import { changedPaths } from './skill-file-diff'

type HistoryTarget = { location: SkillLocation; name: string }
type HistoryActions = { revision: number; refresh: () => void; onClose: () => void }

export function SkillHistory({
  targets,
  preferred,
  ...actions
}: HistoryActions & { targets: HistoryTarget[]; preferred: string }) {
  const t = useTranslate()
  const [choice, setChoice] = useState(preferred)
  const target = targets.find((item) => packageKey(item.location, item.name) === choice)
  if (!target) {
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) {
            actions.onClose()
          }
        }}
      >
        <WorkbenchDiffDialogContent surface="security">
          <DialogHeader>
            <DialogTitle>{t('multihostSkills.history', 'Snapshot history')}</DialogTitle>
            <DialogDescription>
              {t(
                'multihostSkills.historyUnavailable',
                'The selected host or package is unavailable. Choose a package to view its history.'
              )}
            </DialogDescription>
          </DialogHeader>
          <HistoryPicker targets={targets} value="" choose={setChoice} />
          <DialogFooter>
            <Button variant="ghost" onClick={actions.onClose}>
              {t('multihostSkills.close', 'Close')}
            </Button>
          </DialogFooter>
        </WorkbenchDiffDialogContent>
      </Dialog>
    )
  }
  return (
    <PackageHistory
      key={packageKey(target.location, target.name)}
      {...target}
      {...actions}
      targets={targets}
      choose={setChoice}
    />
  )
}
function HistoryPicker({
  targets,
  value,
  choose,
  disabled
}: {
  targets: HistoryTarget[]
  value: string
  choose: (key: string) => void
  disabled?: boolean
}) {
  const t = useTranslate()
  return (
    <WorkbenchPicker
      label={t('multihostSkills.historyPackage', 'Host and package')}
      value={value}
      options={targets.map((item) => ({
        value: packageKey(item.location, item.name),
        label: `${item.location.host.label} · ${item.name}`
      }))}
      disabled={disabled}
      onChange={choose}
    />
  )
}

function PackageHistory({
  targets,
  choose,
  location,
  name,
  revision,
  refresh,
  onClose
}: {
  targets: HistoryTarget[]
  choose: (value: string) => void
  location: SkillLocation
  name: string
  revision: number
  refresh: () => void
  onClose: () => void
}): React.JSX.Element {
  const locale = useIntlLocale()
  const t = useTranslate(),
    [items, setItems] = useState<WorkbenchSnapshot[]>(),
    [chosen, setChosen] = useState(''),
    [file, setFile] = useState('')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const { host, scope, workspaceId } = location
  const inventory = useInventoryLookup()(location)
  const skill = inventory.data?.skills.find((s) => s.name === name)
  useEffect(() => {
    if (!canRead({ host, scope, workspaceId }) || !host.workbenchSupported) {
      return
    }
    let active = true
    void callSkillHost(host, { scope, action: 'history', name }, workspaceId).then(
      (r) => {
        if (active) {
          setItems(r.snapshots)
          setChosen((previous) => previous || r.snapshots[0]?.id || '')
          setError('')
        }
      },
      (e) => {
        if (active) {
          setItems([])
          setError(failureText(e))
        }
      }
    )
    return () => {
      active = false
    }
  }, [host, scope, workspaceId, name, revision])
  const snapshot = items?.find((s) => s.id === chosen)
  const current = useSkillPackage(
    snapshot ? location : undefined,
    name,
    snapshot?.agent ? { agent: snapshot.agent } : 'canonical',
    revision
  )
  const saved = useSkillPackage(
    snapshot ? location : undefined,
    name,
    { snapshot: snapshot?.id ?? '' },
    revision
  )
  const paths = changedPaths(current.data?.files ?? [], saved.data?.files ?? [])
  const path = paths.includes(file) ? file : paths[0]
  const paused = snapshot?.agent
    ? skill?.placements.some((p) => p.agent === snapshot.agent && p.state === 'disabled-copy')
    : skill?.sharedEnabled === false
  const restoreReady =
    inventoryReady(location, inventory) && !paused && saved.ready && current.ready && !busy
  async function rollback() {
    if (!snapshot || !current.data || !restoreReady) {
      return
    }
    setBusy(true)
    setError('')
    try {
      await callSkillHost(
        host,
        {
          scope,
          action: 'rollback',
          name,
          snapshot: snapshot.id,
          expectedVersion: current.data.version
        },
        workspaceId
      )
      setChosen('')
      refresh()
    } catch (e) {
      setError(failureText(e))
    }
    setBusy(false)
  }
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
          <DialogTitle>{t('multihostSkills.history', 'Snapshot history')}</DialogTitle>
          <DialogDescription>
            {host.label} · {name}
          </DialogDescription>
        </DialogHeader>
        <HistoryPicker
          targets={targets}
          value={packageKey(location, name)}
          disabled={busy}
          choose={choose}
        />
        {items?.length ? (
          <WorkbenchPicker
            label={t('multihostSkills.snapshot', 'Snapshot')}
            value={snapshot?.id ?? ''}
            options={items.map((s) => ({
              value: s.id,
              label: `${new Date(s.createdAt).toLocaleString(locale)} · ${
                s.operation
              }${s.agent ? ` · ${s.agent}` : ''}`
            }))}
            disabled={busy}
            onChange={setChosen}
          />
        ) : (
          <p>
            {items
              ? t('multihostSkills.emptyHistory', 'No snapshots for this package.')
              : t('multihostSkills.loading', 'Loading…')}
          </p>
        )}
        {snapshot && saved.ready && current.ready && (
          <>
            {path ? (
              <>
                <WorkbenchPicker
                  label={t('multihostSkills.file', 'File')}
                  value={path}
                  options={paths.map((value) => ({ value, label: value }))}
                  onChange={setFile}
                />
                <SkillDiff
                  key={`${snapshot.id}:${path}`}
                  leftLabel={host.label}
                  rightLabel={t('multihostSkills.snapshot', 'Snapshot')}
                  left={current.data?.files.find((f) => f.path === path)}
                  right={saved.data?.files.find((f) => f.path === path)}
                  path={path}
                  version={null}
                />
              </>
            ) : (
              <p>{t('multihostSkills.noDiff', 'No file differences.')}</p>
            )}
          </>
        )}
        {paused && (
          <p>
            {t(
              'multihostSkills.historyPaused',
              'Enable the selected package in Overview before restoring a snapshot.'
            )}
          </p>
        )}
        {(error || current.error || saved.error) && (
          <p className="text-destructive" role="alert">
            {error || current.error || saved.error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t('multihostSkills.close', 'Close')}
          </Button>
          <Button disabled={!snapshot || !restoreReady} onClick={() => void rollback()}>
            {t('multihostSkills.restore', 'Restore snapshot')}
          </Button>
        </DialogFooter>
      </WorkbenchDiffDialogContent>
    </Dialog>
  )
}
