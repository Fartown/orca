import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import type { WorkbenchSnapshot } from '../../../shared/multihost-skills/workbench-contract'
import { callSkillHost } from './skill-host-client'
import { canRead, failureText, useSkillPackage, type SkillLocation } from './skill-workbench-state'
import { WorkbenchPicker } from './WorkbenchPicker'
import { SkillDiff } from './SkillDiff'
import { changedPaths } from './skill-file-diff'

export function SkillHistory({
  location,
  name,
  revision,
  refresh,
  onClose
}: {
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
  useEffect(() => {
    if (!canRead({ host, scope, workspaceId }) || !host.workbenchSupported) {
      return
    }
    let active = true
    void callSkillHost(host, { scope, action: 'history', name }, workspaceId).then(
      (r) => {
        if (active) {
          setItems(r.snapshots)
        }
      },
      (e) => {
        if (active) {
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
    location,
    name,
    snapshot?.agent ? { agent: snapshot.agent } : 'canonical',
    revision
  )
  const saved = useSkillPackage(
    snapshot ? location : undefined,
    name,
    { snapshot: chosen },
    revision
  )
  const paths = changedPaths(current.data?.files ?? [], saved.data?.files ?? [])
  const path = paths.includes(file) ? file : paths[0]
  async function rollback() {
    if (!snapshot || !current.data || !saved.ready) {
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
      <DialogContent scrollable surface="security">
        <DialogHeader>
          <DialogTitle>{t('multihostSkills.history', 'Snapshot history')}</DialogTitle>
          <DialogDescription>
            {host.label} · {name}
          </DialogDescription>
        </DialogHeader>
        {items?.length ? (
          <WorkbenchPicker
            label={t('multihostSkills.snapshot', 'Snapshot')}
            value={chosen}
            options={items.map((s) => ({
              value: s.id,
              label: `${new Date(s.createdAt).toLocaleString(locale)} · ${
                s.operation
              }${s.agent ? ` · ${s.agent}` : ''}`
            }))}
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
                  key={path}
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
        {(error || current.error || saved.error) && (
          <p className="text-destructive" role="alert">
            {error || current.error || saved.error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t('multihostSkills.close', 'Close')}
          </Button>
          <Button
            disabled={!snapshot || !canRead(location) || !saved.ready || !current.ready || busy}
            onClick={() => void rollback()}
          >
            {t('multihostSkills.restore', 'Restore snapshot')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
