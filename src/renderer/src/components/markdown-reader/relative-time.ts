import type { Translate } from '@/i18n/use-translate'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const DATE_AFTER_DAYS = 30

const midnight = (at: number): number => new Date(at).setHours(0, 0, 0, 0)

/** How long ago something was written: yesterday is the day before, and what is old has its date. */
export function readerTime(at: number, now: number, locale: string, t: Translate): string {
  const ago = Math.max(0, now - at)
  if (ago < MINUTE) {
    return t('markdownReader.time.now', 'just now')
  }
  const days = Math.round((midnight(now) - midnight(at)) / DAY)
  const words = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const count = new Intl.RelativeTimeFormat(locale, { numeric: 'always' })
  if (days <= 0) {
    return ago < HOUR
      ? count.format(-Math.floor(ago / MINUTE), 'minute')
      : count.format(-Math.floor(ago / HOUR), 'hour')
  }
  if (days < DATE_AFTER_DAYS) {
    return days === 1 ? words.format(-1, 'day') : count.format(-days, 'day')
  }
  return new Date(at).toLocaleDateString(locale)
}
