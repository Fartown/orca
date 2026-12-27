import { WorkbenchPicker } from './WorkbenchPicker'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { callSkillHost } from './skill-host-client'
import {
  inventoryReady,
  locationKey,
  failureText,
  packageKey,
  useInventoryLookup,
  writeWorkbenchState,
  type SkillLocation
} from './skill-workbench-state'
import type { Inspection } from './skill-inspection-types'

export function SkillCreateDialog({
  locations,
  initialLocation,
  compact,
  setSelection,
  setExpanded,
  refresh,
  close
}: {
  locations: SkillLocation[]
  initialLocation: string
  compact: boolean
  setSelection: (s: Inspection) => void
  setExpanded: (v: boolean) => void
  refresh: () => void
  close: () => void
}) {
  const t = useTranslate()
  const inventoryFor = useInventoryLookup()
  const [target, setTarget] = useState(() =>
    locations.some((l) => locationKey(l) === initialLocation && inventoryReady(l, inventoryFor(l)))
      ? initialLocation
      : ''
  )
  const selectedLocation = locations.find((l) => locationKey(l) === target)
  const ready = selectedLocation && inventoryReady(selectedLocation, inventoryFor(selectedLocation))
  const [newName, setNewName] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function create() {
    if (!selectedLocation || busy || !ready || !newName.trim()) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const name = newName.trim(),
        loc = selectedLocation,
        scope = loc.scope
      const file = {
        path: 'SKILL.md',
        encoding: 'utf8' as const,
        content: [
          '---',
          `name: ${JSON.stringify(name)}`,
          `description: ${JSON.stringify(name)}`,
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
      if (compact) {
        setExpanded(true)
      }
      setNewName('')
      close()
      refresh()
    } catch (e) {
      setError(failureText(e))
    }
    setBusy(false)
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) {
          close()
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('multihostSkills.newSkill', 'New skill')}</DialogTitle>
          <DialogDescription>
            {selectedLocation
              ? inventoryFor(selectedLocation).data?.root
              : t('multihostSkills.pickDestination', 'Select a destination to create this Skill.')}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
          className="grid gap-3"
        >
          <WorkbenchPicker
            label={t('multihostSkills.copyHost', 'Package host')}
            value={selectedLocation ? target : ''}
            disabled={busy}
            options={locations.map((l) => ({
              value: locationKey(l),
              label: l.host.label,
              disabled: !inventoryReady(l, inventoryFor(l))
            }))}
            onChange={setTarget}
          />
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
            <Button type="button" variant="ghost" onClick={() => close()} disabled={busy}>
              {t('multihostSkills.cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={!ready || busy || !newName.trim()}>
              {t('multihostSkills.create', 'Create and edit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
