import type { Translate } from '../i18n/mobile-i18n'

export function localTaskCreateSourceCopy(t: Translate) {
  return {
    placeholder: t('localTasks.sourceTab.placeholder', 'Search local tasks by title or ref'),
    offline: (host: string): string =>
      t(
        'localTasks.sourceTab.offline',
        '{{host}} is not connected, so tasks can’t be linked now. The tasks below are as last read.',
        { host }
      ),
    readOnly: t(
      'localTasks.sourceTab.readOnly',
      'This task library is read-only here. Update Orca to link tasks.'
    ),
    unavailable: t('localTasks.sourceTab.unavailable', 'The task library is not available now.'),
    clearTask: t('localTasks.sourceTab.clearTask', 'Clear selected task')
  }
}
