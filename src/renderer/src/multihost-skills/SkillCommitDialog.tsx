import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkbenchResults } from '../../../shared/multihost-skills/workbench-contract'
import {
  canRead,
  failureText,
  useInventoryLookup,
  locationKey,
  useWorkbenchState,
  type SkillLocation
} from './skill-workbench-state'
import { callSkillHost } from './skill-host-client'
import { SkillMergeRequest } from './SkillMergeRequest'
import { WorkbenchPicker } from './WorkbenchPicker'

export function SkillCommitDialog({
  location,
  name,
  onClose,
  refresh
}: {
  location: SkillLocation
  name: string
  onClose: () => void
  refresh: () => void
}): React.JSX.Element {
  const inventoryFor = useInventoryLookup()
  const t = useTranslate(),
    inv = inventoryFor(location)
  const dirty = (inv.data?.skills ?? []).filter(
    (s) => s.gitStatus === 'modified' || s.gitStatus === 'untracked'
  )
  const [names, setNames] = useState<string[]>(
    dirty.filter((s) => s.name === name).map((s) => s.name)
  )
  const [agents, setAgents] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(
      dirty.map((s) => [
        s.name,
        s.placements.filter((p) => p.state === 'linked').map((p) => p.agent)
      ])
    )
  )
  const [message, setMessage] = useState(''),
    [branch, setBranch] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [prior, setPrior] = useWorkbenchState<WorkbenchResults['commit'] | null>(
    `commit${locationKey(location)}`,
    null
  )
  const [stage, setStage] = useState(prior ? 'review' : 'commit')
  const project = location.host.workspaces.find((w) => w.id === location.workspaceId)
  async function submit() {
    setBusy(true)
    setError('')
    const skills = names.flatMap((selected) => {
      const skill = dirty.find((s) => s.name === selected)
      return skill?.version
        ? [{ name: skill.name, expectedVersion: skill.version, agents: agents[skill.name] ?? [] }]
        : []
    })
    if (!skills.length || skills.length !== names.length) {
      setError(
        t('multihostSkills.changedSource', 'Source changed. Reopen the plan to review it again.')
      )
      setBusy(false)
      return
    }
    await callSkillHost(
      location.host,
      {
        scope: 'project',
        action: 'commit',
        skills,
        message,
        newBranch: branch.trim() || undefined
      },
      location.workspaceId
    )
      .then((result) => {
        setPrior(result)
        setStage('review')
        refresh()
      })
      .catch((error) => setError(failureText(error)))
      .finally(() => setBusy(false))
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
      <DialogContent surface="security" scrollable>
        <DialogHeader>
          <DialogTitle>{t('multihostSkills.commitTitle', 'Commit project skills')}</DialogTitle>
          <DialogDescription>
            {location.host.label} · {project?.path}
          </DialogDescription>
        </DialogHeader>
        {prior && (
          <WorkbenchPicker
            label={t('multihostSkills.action', 'Action')}
            value={stage}
            onChange={setStage}
            options={[
              { value: 'review', label: t('multihostSkills.openReview', 'Open merge request') },
              { value: 'commit', label: t('multihostSkills.newCommit', 'New commit') }
            ]}
          />
        )}
        {stage === 'review' && prior && project ? (
          <>
            <code className="block break-all text-xs">
              {prior.branch} · {prior.commit}
            </code>
            <SkillMergeRequest
              host={location.host}
              project={project}
              branch={prior.branch}
              skill={name}
            />
          </>
        ) : (
          <>
            <div className="scrollbar-sleek max-h-60 overflow-auto">
              {dirty.map((s) => (
                <div key={s.name} className="border-b py-2">
                  <label className="flex items-center gap-2">
                    <Checkbox
                      checked={names.includes(s.name)}
                      disabled={!s.version || busy}
                      onCheckedChange={(v) =>
                        setNames((ns) =>
                          v === true ? [...ns, s.name] : ns.filter((n) => n !== s.name)
                        )
                      }
                    />
                    {s.name} <code className="ml-auto text-xs">{s.gitStatus}</code>
                  </label>
                  {names.includes(s.name) &&
                    s.placements
                      .filter((p) => p.state === 'linked' || p.state === 'absent')
                      .map((p) => (
                        <label key={p.agent} className="ml-6 flex items-center gap-2 text-xs">
                          <Checkbox
                            checked={agents[s.name]?.includes(p.agent) ?? false}
                            disabled={busy}
                            onCheckedChange={(v) =>
                              setAgents((a) => ({
                                ...a,
                                [s.name]:
                                  v === true
                                    ? [...(a[s.name] ?? []), p.agent]
                                    : (a[s.name] ?? []).filter((k) => k !== p.agent)
                              }))
                            }
                          />
                          {p.path}
                        </label>
                      ))}
                </div>
              ))}
              {!dirty.length && (
                <p className="text-sm">
                  {t(
                    'multihostSkills.noGitChanges',
                    'No changed skill packages in this workspace.'
                  )}
                </p>
              )}
            </div>
            <label className="grid gap-1 text-xs">
              {t('multihostSkills.branch', 'New branch (optional)')}
              <Input value={branch} disabled={busy} onChange={(e) => setBranch(e.target.value)} />
            </label>
            <label className="grid gap-1 text-xs">
              {t('multihostSkills.commitMessage', 'Commit message')}
              <Input value={message} disabled={busy} onChange={(e) => setMessage(e.target.value)} />
            </label>
          </>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t('multihostSkills.close', 'Close')}
          </Button>
          {stage === 'commit' && (
            <Button
              disabled={
                busy ||
                !canRead(location) ||
                !location.host.workbenchSupported ||
                !names.length ||
                !message.trim()
              }
              onClick={() => void submit()}
            >
              {t('multihostSkills.commitSelected', 'Commit selected skills')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
