import type { Translate } from '@/i18n/use-translate'
export function inspectionLabels(t: Translate) {
  const tabs = {
    overview: t('multihostSkills.overview', 'Overview'),
    edit: t('multihostSkills.edit', 'Edit'),
    review: t('multihostSkills.review', 'Review'),
    diff: t('multihostSkills.diff', 'Diff')
  }
  const sources = {
    host: t('multihostSkills.crossHost', 'Across hosts'),
    head: t('multihostSkills.gitHead', 'Git HEAD'),
    draft: t('multihostSkills.draft', 'Unsaved draft'),
    agent: t('multihostSkills.agentCopy', 'Agent copy')
  }
  const placementLabels = {
    shared: t('multihostSkills.shared', 'Shared root'),
    linked: t('multihostSkills.linked', 'Linked'),
    copy: t('multihostSkills.copy', 'Independent copy'),
    'disabled-copy': t('multihostSkills.disabledCopy', 'Disabled copy'),
    absent: t('multihostSkills.absent', 'Absent'),
    external: t('multihostSkills.external', 'External link')
  }
  return { tabs, sources, placementLabels }
}
