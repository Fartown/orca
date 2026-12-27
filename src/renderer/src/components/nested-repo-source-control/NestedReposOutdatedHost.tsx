import { useTranslate } from '@/i18n/use-translate'
import {
  EXECUTION_HOST_LABEL_FIELDS,
  selectExecutionHostDisplayLabel
} from '@/runtime/hosts/display/execution-host-display-label'
import type { TaskFolderSourceControlRoute } from '@/runtime/source-control/git/runtime-task-folder-client'
import { useAppStoreFields } from '@/store/use-app-store-keys'

/** Names the host whose Orca is too old to list the project's repositories. */
export function NestedReposOutdatedHost({
  route
}: {
  route: TaskFolderSourceControlRoute
}): React.JSX.Element {
  const t = useTranslate()
  const { hostId, target } = route
  const hostLabel = useAppStoreFields(EXECUTION_HOST_LABEL_FIELDS, (state) =>
    target.kind === 'environment' && hostId
      ? selectExecutionHostDisplayLabel(state, hostId, { t })
      : null
  )
  return (
    <>
      {t(
        'sourceControl.nestedRepos.updateHost',
        "Update Orca on {{host}} (and on the computer it's reached through) to see the repositories in this project",
        { host: hostLabel ?? t('gitGraph.thisHost', 'this host') }
      )}
    </>
  )
}
