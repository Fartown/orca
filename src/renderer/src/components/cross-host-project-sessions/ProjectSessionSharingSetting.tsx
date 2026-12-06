import { useEffect, useId, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Switch } from '../ui/switch'

type Grant = { enabled: boolean; pairingRevision: number }

function readGrant(value: unknown): Grant {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('enabled' in value) ||
    typeof value.enabled !== 'boolean' ||
    !('pairingRevision' in value) ||
    typeof value.pairingRevision !== 'number'
  ) {
    throw new Error('Invalid project session grant')
  }
  return { enabled: value.enabled, pairingRevision: value.pairingRevision }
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

export function ProjectSessionSharingSetting({ environmentId }: { environmentId: string }) {
  const t = useTranslate()
  const label = useId()
  const description = useId()
  const [grant, setGrant] = useState<Grant | null>(null)
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [refresh, setRefresh] = useState(0)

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
    if (!grant || saving) {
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
          aria-describedby={description}
          checked={grant?.enabled ?? false}
          disabled={!grant || saving}
          pending={saving ? 'saving' : undefined}
          onCheckedChange={update}
        />
      </div>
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
