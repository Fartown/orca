import type { Translate } from '../../i18n/mobile-i18n'

/** What the task page's "To confirm" list says: sessions whose task draft nobody answered yet. */
export function localTaskPendingDraftsCopy(translate: Translate) {
  return {
    title: translate('localTasks.drafts.title', 'To confirm'),
    open: translate('localTasks.drafts.open', 'Sessions open'),
    closed: translate('localTasks.drafts.closed', 'Sessions closed'),
    archive: (count: number): string =>
      translate('localTasks.drafts.archive', 'Closed two weeks ago or more ({{count}})', { count }),
    empty: translate(
      'localTasks.drafts.empty',
      'No drafts waiting. A session gets one after its first message; confirm it to make a task.'
    ),
    loading: translate('localTasks.drafts.loading', 'Reading drafts…'),
    loadFailed: translate('localTasks.drafts.loadFailed', 'Could not read the drafts.'),
    running: translate('localTasks.drafts.running', 'Session open'),
    closedAt: (time: string): string =>
      translate('localTasks.drafts.closedAt', 'Session closed {{time}}', { time }),
    unverifiable: (host: string): string =>
      translate('localTasks.drafts.unverifiable', 'Cannot tell: {{host}} is out of contact', {
        host
      }),
    openSession: translate('localTasks.drafts.openSession', 'Open session'),
    continue: translate('localTasks.drafts.continue', 'Continue'),
    review: translate('localTasks.drafts.review', 'Review and confirm'),
    continueUnsupported: translate(
      'localTasks.drafts.continueUnsupported',
      'This session cannot be resumed; start a new one in its workspace.'
    ),
    continueOnServer: translate(
      'localTasks.drafts.continueOnServer',
      'Sessions on a server cannot be resumed from the phone; continue on the computer.'
    ),
    continueNoWorkspace: translate(
      'localTasks.drafts.continueNoWorkspace',
      'Its workspace is no longer here.'
    ),
    continueFailed: translate('localTasks.drafts.continueFailed', 'Could not resume the session.'),
    unknownHostPlatform: translate(
      'agentHistory.panel.unknownHostPlatform',
      'Unable to determine host platform.'
    )
  }
}

export type LocalTaskPendingDraftsCopy = ReturnType<typeof localTaskPendingDraftsCopy>
