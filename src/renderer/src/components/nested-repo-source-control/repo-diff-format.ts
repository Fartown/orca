import { STATUS_COLORS } from '@/lib/source-control/paths/git-path-decoration'

/** The class a unified diff line is rendered with. */
export function diffLineClass(line: string): string {
  if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) {
    return 'text-muted-foreground/80'
  }
  if (line.startsWith('+')) {
    return 'bg-status-success-background text-status-success'
  }
  if (line.startsWith('-')) {
    return 'bg-destructive/10 text-destructive'
  }
  return 'text-muted-foreground'
}

/** The color a status letter is rendered with. */
export function statusDecorationColor(statusChar: string): string {
  if (statusChar === 'U') {
    return STATUS_COLORS.untracked
  }
  if (statusChar.includes('A')) {
    return STATUS_COLORS.added
  }
  if (statusChar.includes('D')) {
    return STATUS_COLORS.deleted
  }
  if (statusChar.includes('R')) {
    return STATUS_COLORS.renamed
  }
  return STATUS_COLORS.modified
}
