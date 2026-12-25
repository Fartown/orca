import { getIntlLocale } from '@/i18n/i18n'

export function formatCommentTime(createdAt: string, compact = false): string {
  return new Intl.DateTimeFormat(getIntlLocale(), {
    month: compact ? 'numeric' : 'short',
    day: 'numeric',
    hourCycle: compact ? 'h23' : undefined,
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(createdAt))
}
