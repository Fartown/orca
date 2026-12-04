import { useEffect, useMemo, useRef, useState } from 'react'
import { ArtifactListSearchField } from '@/components/artifacts/ArtifactListSearchField'
import { RailPageRefreshButton } from '@/components/rail-page/RailPageHeader'
import { ArtifactsPageSkeleton } from '@/components/artifacts/ArtifactsPageSkeleton'
import { ArtifactsPageErrorBanner } from '@/components/artifacts/ArtifactsPageStates'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { LanArtifactHostSection } from './LanArtifactHostSection'
import { useLanArtifactHosts } from './use-lan-artifact-hosts'
import { useConfirmStopSharing } from '../use-confirm-stop-sharing'
import { useBoundedHostRows } from '@/components/host-picker/use-bounded-host-rows'
import { HostListSearchField } from '@/components/host-picker/HostListSearchField'
import { HostListOverflowNote } from '@/components/host-picker/HostListOverflowNote'
import { noHostsMatchLabel } from '@/components/host-picker/host-picker-copy'

/** Shared workspaces grouped by the computer that serves them. */
export default function LanArtifactsPage(): React.JSX.Element {
  const t = useTranslate()
  const searchRef = useRef<HTMLInputElement>(null)
  const closePage = useAppStore((state) => state.closeArtifactsPage)
  const openSettingsPage = useAppStore((state) => state.openSettingsPage)
  const openSettingsTarget = useAppStore((state) => state.openSettingsTarget)
  const confirmStop = useConfirmStopSharing()
  const { hosts, loading, error, stoppingToken, reload, stopWorkspace } = useLanArtifactHosts()
  const [query, setQuery] = useState('')
  const hostChoices = useMemo(
    () =>
      hosts.map((listing) => ({
        id: listing.host.executionHostId,
        label: listing.host.label,
        listing
      })),
    [hosts]
  )
  const rows = useBoundedHostRows(hostChoices)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      const target = event.target
      if (event.key !== 'Escape' || event.defaultPrevented || !(target instanceof HTMLElement)) {
        return
      }
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target.isContentEditable
      ) {
        return
      }
      event.preventDefault()
      closePage()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closePage])

  const totalWorkspaces = hosts.reduce((sum, host) => sum + host.workspaces.length, 0)

  return (
    <main className="relative flex h-full min-h-0 flex-1 flex-col bg-background pt-5 text-foreground md:pt-6">
      <header
        className="flex shrink-0 items-center gap-3 px-3 pb-3 md:px-5"
        // Why: keep the title clear of Windows/Linux window controls, like the upstream page.
        style={{ paddingRight: 'max(0.75rem, var(--window-controls-width, 0px))' }}
      >
        <h1 className="flex-1 truncate text-base font-semibold leading-8">
          {t('auto.components.selfHostedArtifacts.page.title', 'Artifacts')}
        </h1>
        <ArtifactListSearchField
          className="max-w-64"
          inputRef={searchRef}
          onClear={() => setQuery('')}
          query={query}
          onQueryChange={setQuery}
        />
        <RailPageRefreshButton
          label={t('auto.components.artifacts.ArtifactsPage.refresh', 'Refresh')}
          onRefresh={() => void reload()}
          busy={loading}
        />
      </header>
      {error ? (
        <ArtifactsPageErrorBanner error={error} loading={loading} onRetry={() => void reload()} />
      ) : null}
      {loading && hosts.length === 0 ? (
        <ArtifactsPageSkeleton />
      ) : (
        <div className="scrollbar-sleek min-h-0 flex-1 space-y-6 overflow-y-auto px-3 pb-6 md:px-5">
          {rows.searchable ? (
            <HostListSearchField value={rows.query} onChange={rows.setQuery} />
          ) : null}
          {rows.query.trim() && rows.shown.length === 0 ? (
            <p className="text-xs text-muted-foreground">{noHostsMatchLabel(t)}</p>
          ) : null}
          {totalWorkspaces === 0 && hosts.every((host) => host.service.state !== 'unverifiable') ? (
            <p className="text-xs text-muted-foreground">
              {t(
                'auto.components.selfHostedArtifacts.page.empty',
                'Nothing is shared yet. Open a file and choose Share on local network.'
              )}
            </p>
          ) : null}
          {rows.shown.map(({ listing }) => (
            <LanArtifactHostSection
              key={listing.host.executionHostId}
              listing={listing}
              query={query}
              stoppingToken={stoppingToken}
              onOpenSettings={() => {
                openSettingsTarget({ pane: 'artifacts', repoId: null })
                openSettingsPage()
              }}
              onStopWorkspace={(workspace) =>
                void confirmStop(workspace.label).then((accepted) =>
                  accepted
                    ? stopWorkspace(listing.host.executionHostId, workspace.token)
                    : undefined
                )
              }
            />
          ))}
          <HostListOverflowNote hiddenCount={rows.hiddenCount} />
        </div>
      )}
    </main>
  )
}
