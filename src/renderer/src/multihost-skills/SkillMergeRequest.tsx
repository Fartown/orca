import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import {
  hostedReviewCreateFailureMessage,
  localizedCreateFailure
} from '@/components/right-sidebar/hosted-review/provider-actions/hosted-review-create-failure-copy'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  callSkillHost,
  getReachableSkillTarget,
  type SkillHost,
  type SkillHostWorkspace
} from './skill-host-client'
import type { RpcMethodName } from '../../../shared/rpc-contract/rpc-params-catalog.generated'
import type { GitStatusResult } from '../../../shared/git/status/git-status-types'
import type {
  HostedReviewCreationEligibility,
  CreateHostedReviewResult
} from '../../../shared/source-control/hosted-review/hosted-review-contracts'
import {
  normalizeHostedReviewBaseRef,
  normalizeHostedReviewHeadRef
} from '../../../shared/source-control/hosted-review/hosted-review-refs'
import { failureText } from './skill-workbench-state'

export function SkillMergeRequest({
  host,
  project,
  branch,
  commit,
  skill
}: {
  host: SkillHost
  project: SkillHostWorkspace
  branch: string
  commit: string
  skill: string
}) {
  const t = useTranslate()
  const [base, setBase] = useState('')
  const [title, setTitle] = useState(skill)
  const [eligibility, setEligibility] = useState<HostedReviewCreationEligibility>()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!project.repoId) {
    return null
  }
  const selectors = { worktree: `id:${project.id}`, repo: project.repoId }
  const rpc = <T,>(method: RpcMethodName, params: unknown): Promise<T> =>
    callRuntimeRpc<T>(getReachableSkillTarget(host), method, params, {
      wake: false,
      expectedEnvironmentPairingRevision: host.pairingRevision,
      timeoutMs: 60_000
    })
  const checkedStatus = async () => {
    const status = await rpc<GitStatusResult>('git.status', {
      worktree: selectors.worktree,
      includeLineStats: false
    })
    if (status.readError) {
      throw new Error(status.readError)
    }
    if (!status.branch || normalizeHostedReviewHeadRef(status.branch) !== branch) {
      throw new Error(
        t('multihostSkills.branchChanged', 'The project is no longer on {{branch}}.', { branch })
      )
    }
    if (status.head !== commit) {
      throw new Error(
        t(
          'multihostSkills.reviewHeadChanged',
          'The branch no longer points to commit {{commit}}. Review the current commit before publishing.',
          { commit }
        )
      )
    }
    return status
  }
  const check = async () => {
    const status = await checkedStatus()
    const next = await rpc<HostedReviewCreationEligibility>('hostedReview.getCreationEligibility', {
      ...selectors,
      branch,
      base: base.trim() || undefined,
      currentHeadOid: status.head,
      hasUncommittedChanges: status.entries.length > 0,
      ...status.upstreamStatus
    })
    setEligibility(next)
    if (!base && next.defaultBaseRef) {
      setBase(normalizeHostedReviewBaseRef(next.defaultBaseRef))
    }
    if (next.review?.url) {
      setUrl(next.review.url)
    }
    return next
  }
  const run = async (action: 'check' | 'publish' | 'create') => {
    setBusy(true)
    setError('')
    try {
      const next = await check()
      if (action === 'publish' && (next.nextAction === 'publish' || next.nextAction === 'push')) {
        await checkedStatus()
        await callSkillHost(
          host,
          { scope: 'project', action: 'publish', branch, commit },
          project.id
        )
        await check()
      }
      if (action === 'create' && next.canCreate) {
        await checkedStatus()
        const result = await rpc<CreateHostedReviewResult>('hostedReview.create', {
          ...selectors,
          provider: next.provider,
          base: normalizeHostedReviewBaseRef(base),
          head: branch,
          title: title.trim(),
          body: '',
          draft: false
        })
        if (result.ok) {
          setUrl(result.url)
        } else if (result.existingReview?.url) {
          setUrl(result.existingReview.url)
        } else {
          setError(localizedCreateFailure(result, next.provider))
        }
      }
    } catch (e) {
      setError(failureText(e))
    }
    setBusy(false)
  }
  const canAct = host.reachable && !busy
  return (
    <div className="grid gap-2 border-t pt-3">
      {url ? (
        <Button
          size="sm"
          variant="link"
          onClick={() => openAppHttpLink(url, { worktreeId: project.id })}
        >
          {t('multihostSkills.openReview', 'Open merge request')}
        </Button>
      ) : (
        <>
          <label className="grid gap-1 text-xs">
            {t('multihostSkills.targetBranch', 'Target branch')}
            <Input
              value={base}
              onChange={(e) => {
                setBase(e.target.value)
                setEligibility(undefined)
              }}
            />
          </label>
          <label className="grid gap-1 text-xs">
            {t('multihostSkills.reviewTitle', 'Review title')}
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!canAct}
              onClick={() => void run('check')}
            >
              {t('multihostSkills.checkReview', 'Check review availability')}
            </Button>
            {(eligibility?.nextAction === 'publish' || eligibility?.nextAction === 'push') &&
              (host.managementSupported ? (
                <Button size="sm" disabled={!canAct} onClick={() => void run('publish')}>
                  {t('multihostSkills.publishBranch', 'Push {{branch}}', { branch })}
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t(
                    'multihostSkills.publishUpgrade',
                    'Update Orca on this host to push the reviewed commit.'
                  )}
                </p>
              ))}
            {eligibility?.canCreate && (
              <Button
                size="sm"
                disabled={!canAct || !title.trim() || !base.trim()}
                onClick={() => void run('create')}
              >
                {t('multihostSkills.createReview', 'Create review')}
              </Button>
            )}
          </div>
          {eligibility && !eligibility.canCreate && (
            <p role="status" className="text-xs text-muted-foreground">
              {hostedReviewCreateFailureMessage(
                eligibility.blockedReason ?? 'review_lookup_unavailable',
                eligibility.provider,
                base,
                branch,
                t
              ) ??
                t('multihostSkills.reviewUnavailable', 'Review is unavailable for this project.')}
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
