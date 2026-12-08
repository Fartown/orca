import { Pressable, Text, View } from 'react-native'
import { Plus } from 'lucide-react-native'
import { countLocalTaskPendingDrafts } from '../../../src/shared/local-tasks/session-recommendation/local-task-pending-drafts'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { LocalTaskFormMode } from './local-task-form-state'
import { localTasksCopy } from './local-tasks-copy'
import { localTaskStylesSheet } from './local-tasks-styles'
import type { LocalTasksLibrary } from './use-local-tasks-library'
import type { LocalTaskPendingDraftSite } from './session-recommendation/local-task-pending-draft-row'
import { LocalTaskPendingDraftsView } from './session-recommendation/local-task-pending-drafts-view'

/**
 * A library without a project: the way to make one, and the session drafts already waiting, since
 * a repository's first draft is the one that offers to make its project.
 */
export function LocalTasksNoProjectView(props: {
  library: LocalTasksLibrary
  site: LocalTaskPendingDraftSite
  now: number
  canWrite: boolean
  readOnly: boolean | undefined
  draftsSupported: boolean
  bottomInset: number
  onNavigate: (href: string) => void
  onNewProject: () => void
  onEdit: (mode: LocalTaskFormMode) => void
}) {
  const t = useMobileTranslation()
  const localTaskStyles = useThemedStyles(localTaskStylesSheet)
  const colors = useMobileColors()
  const copy = localTasksCopy(t)
  const drafts = props.library.pendingDrafts
  const waiting =
    props.draftsSupported &&
    drafts !== undefined &&
    countLocalTaskPendingDrafts(drafts.recommendations, drafts.closed) > 0
  return (
    <>
      <View style={[localTaskStyles.centered, waiting && localTaskStyles.centeredCompact]}>
        <Text style={localTaskStyles.centeredTitle}>{copy.noProjects}</Text>
        <Text style={localTaskStyles.centeredText}>{copy.noProjectsHint}</Text>
        {props.readOnly ? null : (
          <Pressable
            style={localTaskStyles.secondaryButton}
            onPress={props.onNewProject}
            accessibilityRole="button"
          >
            <Plus size={16} color={colors.textPrimary} />
            <Text style={localTaskStyles.secondaryButtonText}>{copy.createProject}</Text>
          </Pressable>
        )}
      </View>
      {waiting ? (
        <LocalTaskPendingDraftsView
          library={props.library}
          site={props.site}
          now={props.now}
          canWrite={props.canWrite}
          bottomInset={props.bottomInset}
          onNavigate={props.onNavigate}
          onEdit={props.onEdit}
        />
      ) : null}
    </>
  )
}
