/** A library preference: `'0'` turns automatic recommendation off, `'1'` on. */
export const LOCAL_TASK_AUTO_RECOMMEND_PREFERENCE_KEY = 'autoRecommend'

// Why exported alone: the accuracy evaluation may flip the default before release.
export const LOCAL_TASK_AUTO_RECOMMEND_DEFAULT = true

export function isLocalTaskAutoRecommendOn(stored: string | null | undefined): boolean {
  return stored === null || stored === undefined
    ? LOCAL_TASK_AUTO_RECOMMEND_DEFAULT
    : stored !== '0'
}
