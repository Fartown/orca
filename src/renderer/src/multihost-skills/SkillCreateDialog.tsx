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
  failureText,
  packageKey,
  useInventoryLookup,
  writeWorkbenchState,
  type SkillLocation
} from './skill-workbench-state'
import type { Inspection } from './skill-inspection-types'

export function SkillCreateDialog({
  selectedLocation,
  ready,
  compact,
  setSelection,
  setExpanded,
  refresh,
  close
}: {
  selectedLocation: SkillLocation
  ready: boolean
  compact: boolean
  setSelection: (s: Inspection) => void
  setExpanded: (v: boolean) => void
  refresh: () => void
  close: () => void
}) {
  const t = useTranslate()
  const inventoryFor = useInventoryLookup()
  const scope = selectedLocation.scope
  const [newName, setNewName] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function create() {
    if (busy || !ready || !newName.trim()) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const name = newName.trim(),
        loc = selectedLocation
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
            {selectedLocation.host.label} · {inventoryFor(selectedLocation).data?.root}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
          className="grid gap-3"
        >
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
