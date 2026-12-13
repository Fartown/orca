import { LoaderCircle } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

function diffLineClass(line: string): string {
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

/** A unified diff rendered inline under the file it belongs to. */
export function RepoDiffBlock({
  loading,
  diff
}: {
  loading: boolean
  diff: string | undefined
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="scrollbar-sleek mx-3 my-1 max-h-52 overflow-auto rounded-md border border-border/70 bg-background font-mono text-2xs leading-relaxed">
      {loading ? (
        <div className="flex items-center gap-1.5 px-2.5 py-2 text-muted-foreground">
          <LoaderCircle className="size-3 animate-spin" />
          {t('sourceControl.multiRepo.loadingDiff', 'Loading diff...')}
        </div>
      ) : (
        <pre className="py-1.5 whitespace-pre-wrap break-all">
          {(diff ?? '').split('\n').map((line, index) => (
            <div key={index} className={cn('px-2.5', diffLineClass(line))}>
              {line || ' '}
            </div>
          ))}
        </pre>
      )}
    </div>
  )
}
