import type { Translate } from '@/i18n/use-translate'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const DATE_AFTER_DAYS = 30

const midnight = (at: number): number => new Date(at).setHours(0, 0, 0, 0)

/** How long ago something was written: within an hour by the minute, else yesterday is the day before, and what is old has its date. */
export function readerTime(at: number, now: number, locale: string, t: Translate): string {
  const ago = Math.max(0, now - at)
  if (ago < MINUTE) {
    return t('markdownReader.time.now', 'just now')
  }
  const days = Math.round((midnight(now) - midnight(at)) / DAY)
  const count = (value: number, unit: 'minute' | 'hour' | 'day'): string =>
    new Intl.RelativeTimeFormat(locale, { numeric: 'always' })
      .format(-value, unit)
      // Chinese is written with a space here, as all other counts of the page are.
      .replace(/(\d)(?=\p{Script=Han})/u, '$1 ')
  if (ago < HOUR) {
    return count(Math.floor(ago / MINUTE), 'minute')
  }
  if (days <= 0) {
    return count(Math.floor(ago / HOUR), 'hour')
  }
  if (days === 1) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-1, 'day')
  }
  if (days < DATE_AFTER_DAYS) {
    return count(days, 'day')
  }
  return new Date(at).toLocaleDateString(locale)
}
