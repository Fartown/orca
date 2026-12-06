import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useEffect, useId, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Switch } from '../ui/switch'

type Grant = {
  enabled: boolean
  pairingRevision: number
  pendingRevokeRevision: number | null
}

function readGrant(value: unknown): Grant {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('enabled' in value) ||
    typeof value.enabled !== 'boolean' ||
    !('pairingRevision' in value) ||
    typeof value.pairingRevision !== 'number' ||
    !('pendingRevokeRevision' in value) ||
    (value.pendingRevokeRevision !== null && typeof value.pendingRevokeRevision !== 'number')
  ) {
    throw new Error('Invalid project session grant')
  }
  return {
    enabled: value.enabled,
    pairingRevision: value.pairingRevision,
    pendingRevokeRevision: value.pendingRevokeRevision
  }
}

async function projectSessionGrant(
  environmentId: string,
  change?: { enabled: boolean; pairingRevision: number }
): Promise<Grant> {
  const method = change
    ? change.enabled
      ? 'projectSessions.collabAllow'
      : 'projectSessions.collabDisallow'
    : 'projectSessions.collabStatus'
  const response = await window.api.runtime.call({
    method,
    params: {
      environmentId,
      ...(change ? { expectedPairingRevision: change.pairingRevision } : {})
    }
  })
  if (!response.ok) {
    throw new Error(response.error.message)
  }
  return readGrant(response.result)
}

export function ProjectSessionSharingSetting({
  environmentId,
  row
}: {
  environmentId: string
  row: {
    isReachable: boolean
    effectiveDetails?: { status: string; runtimeStatus: object | null } | null
  }
}) {
  if (isWebClientLocation()) {
    return null
  }
  const runtimeStatus =
    row.isReachable && row.effectiveDetails?.status === 'ready'
      ? row.effectiveDetails.runtimeStatus
      : null
  return (
    <ProjectSessionSharingControl environmentId={environmentId} runtimeStatus={runtimeStatus} />
  )
}

function ProjectSessionSharingControl({
  environmentId,
  runtimeStatus
}: {
  environmentId: string
  runtimeStatus: object | null
}) {
  const t = useTranslate()
  const label = useId()
  const description = useId()
  const [grant, setGrant] = useState<Grant | null>(null)
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const unsupported =
    runtimeStatus !== null &&
    !(
      'orchestrationProjectSessionPull' in runtimeStatus &&
      runtimeStatus.orchestrationProjectSessionPull === true
    )
  const waiting = useId()
  const status = unsupported
    ? t(
        'auto.components.settings.serverList.projectSessionsUpdate',
        'Update Orca on this server to share project sessions.'
      )
    : grant?.pendingRevokeRevision != null
      ? t(
          'auto.components.settings.serverList.projectSessionsRevokePending',
          'Sharing is turned off here. The server will be notified when it reconnects.'
        )
      : runtimeStatus === null && grant?.enabled
        ? t(
            'auto.components.settings.serverList.projectSessionsWaiting',
            'Sharing will start when this server is connected.'
          )
        : null

  useEffect(() => {
    let active = true
    void projectSessionGrant(environmentId).then(
      (current) => {
        if (active) {
          setGrant(current)
        }
      },
      () => {
        if (active) {
          setError(true)
        }
      }
    )
    return () => {
      active = false
    }
  }, [environmentId, refresh])

  function update(enabled: boolean): void {
    if (!grant || saving || (enabled && unsupported)) {
      return
    }
    setSaving(true)
    void projectSessionGrant(environmentId, {
      enabled,
      pairingRevision: grant.pairingRevision
    }).then(
      (current) => {
        setGrant(current)
        setSaving(false)
      },
      () => {
        setGrant(null)
        setError(true)
        setSaving(false)
      }
    )
  }

  return (
    <div className="space-y-2 border-t border-border pt-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p id={label} className="font-medium text-foreground">
            {t(
              'auto.components.settings.serverList.projectSessionsLabel',
              'Share project sessions'
            )}
          </p>
          <p id={description} className="text-muted-foreground">
            {t(
              'auto.components.settings.serverList.projectSessionsDescription',
              'Let this server discover sessions from projects that appear together in the sidebar.'
            )}
          </p>
        </div>
        <Switch
          aria-labelledby={label}
          aria-describedby={status ? `${description} ${waiting}` : description}
          checked={grant?.enabled ?? false}
          disabled={!grant || saving || (unsupported && !grant.enabled)}
          pending={saving ? 'saving' : undefined}
          onCheckedChange={update}
        />
      </div>
      {status ? (
        <p id={waiting} className="text-muted-foreground" role="status">
          {status}
        </p>
      ) : null}
      {error ? (
        <div className="flex items-center justify-between gap-3" role="status">
          <p className="text-muted-foreground">
            {t(
              'auto.components.settings.serverList.projectSessionsUnavailable',
              'Orca couldn’t load project session sharing for this server.'
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              setError(false)
              setRefresh((current) => current + 1)
            }}
          >
            {t('auto.components.settings.serverList.retry', 'Retry')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
