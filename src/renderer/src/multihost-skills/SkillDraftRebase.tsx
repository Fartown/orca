import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type {
  WorkbenchFile,
  WorkbenchPackage
} from '../../../shared/multihost-skills/workbench-contract'
import { callSkillHost } from './skill-host-client'
import type { SkillLocation } from './skill-workbench-state'
import { changedPaths } from './skill-file-diff'
import { rebaseReviewedFiles, type FileDraft } from './skill-file-draft'

type RebaseProps = {
  draft: FileDraft
  current: WorkbenchPackage
  location: SkillLocation
  disabled: boolean
  setDraft: (next: FileDraft | null) => void
}

async function originalFiles(location: SkillLocation, name: string, version: string | null) {
  if (!version) {
    return []
  }
  const { host, scope, workspaceId } = location
  const history = await callSkillHost(host, { scope, action: 'history', name }, workspaceId)
  const original = history.snapshots.find((item) => !item.agent && item.version === version)
  if (!original) {
    return undefined
  }
  const saved = await callSkillHost(
    host,
    { scope, action: 'read', name, source: { snapshot: original.id } },
    workspaceId
  )
  return saved.version === version ? saved.files : undefined
}

function ReviewLegacyDraft({
  current,
  location,
  disabled,
  setDraft,
  draft,
  close
}: RebaseProps & {
  draft: { expectedVersion: string | null; files: WorkbenchFile[] }
  close: () => void
}) {
  const t = useTranslate()
  const [selected, setSelected] = useState<string[]>()
  const [knownBase, setKnownBase] = useState(false)
  const { name } = current
  const { host, scope, workspaceId } = location
  useEffect(() => {
    let active = true
    void originalFiles({ host, scope, workspaceId }, name, draft.expectedVersion)
      .catch(() => undefined)
      .then((base) => {
        if (active) {
          setKnownBase(Boolean(base))
          setSelected(base ? changedPaths(base, draft.files) : [])
        }
      })
    return () => {
      active = false
    }
  }, [host, scope, workspaceId, name, draft])
  const paths = changedPaths(current.files, draft.files)
  const desired = new Set(draft.files.map((file) => file.path))
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
    >
      <DialogContent surface="security" scrollable>
        <DialogHeader>
          <DialogTitle>{t('multihostSkills.reviewLegacyDraft', 'Review older draft')}</DialogTitle>
          <DialogDescription>
            {knownBase
              ? t(
                  'multihostSkills.knownDraftBase',
                  'Changes from the original snapshot are selected. Unchecked files keep the current host version.'
                )
              : t(
                  'multihostSkills.chooseDraftFiles',
                  'Select the older draft changes to keep. Unchecked files keep the current host version.'
                )}
          </DialogDescription>
        </DialogHeader>
        {selected ? (
          paths.map((path) => (
            <label key={path} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={selected.includes(path)}
                onCheckedChange={(on) =>
                  setSelected(
                    on === true ? [...selected, path] : selected.filter((p) => p !== path)
                  )
                }
              />
              <span className="break-all font-mono">{path}</span>
              {!desired.has(path) && (
                <span className="text-muted-foreground">
                  {t('multihostSkills.draftDelete', 'Delete from host')}
                </span>
              )}
            </label>
          ))
        ) : (
          <p>{t('multihostSkills.loading', 'Loading…')}</p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            {t('multihostSkills.close', 'Close')}
          </Button>
          <Button
            disabled={disabled || selected === undefined}
            onClick={() => {
              if (selected) {
                setDraft(rebaseReviewedFiles(current, draft.files, selected))
                close()
              }
            }}
          >
            {t('multihostSkills.applyDraftChoice', 'Use selected changes')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function SkillDraftRebase(props: RebaseProps) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const { draft, current, setDraft } = props
  return (
    <>
      <Button
        size="xs"
        variant="outline"
        disabled={props.disabled}
        onClick={() => {
          if ('files' in draft) {
            setOpen(true)
          } else {
            setDraft({ ...draft, expectedVersion: current.version })
          }
        }}
      >
        {t('multihostSkills.rebaseDraft', 'Keep draft against this version')}
      </Button>
      {open && 'files' in draft && (
        <ReviewLegacyDraft {...props} draft={draft} close={() => setOpen(false)} />
      )}
    </>
  )
}
