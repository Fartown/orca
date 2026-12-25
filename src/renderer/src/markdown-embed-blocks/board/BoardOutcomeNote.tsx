import type React from 'react'
import { Check, CircleAlert } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { BoardOutcome } from './board-export'

/** Tells the reader how it ended, and why when it went wrong. */
export function BoardOutcomeNote({
  outcome,
  className
}: {
  outcome: BoardOutcome
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const notes: Record<BoardOutcome, string> = {
    copied: t('markdownEmbedBlocks.copied', 'Copied'),
    downloaded: t('markdownEmbedBlocks.downloaded', 'Downloaded'),
    pictureDownloaded: t(
      'markdownEmbedBlocks.imageDownloaded',
      'This page cannot copy images, so it was downloaded'
    ),
    copyRefused: t(
      'markdownEmbedBlocks.copyRefused',
      'Could not copy: the clipboard is not available'
    ),
    copyUndrawn: t(
      'markdownEmbedBlocks.copyUndrawn',
      'Could not copy: this drawing did not turn into an image'
    ),
    downloadUndrawn: t(
      'markdownEmbedBlocks.downloadUndrawn',
      'Could not download: this drawing did not turn into a file'
    )
  }
  const failed = /Refused|Undrawn/.test(outcome)
  const Icon = failed ? CircleAlert : Check
  return (
    <span
      role="status"
      data-board-outcome={outcome}
      className={cn(
        'flex items-start gap-1.5 text-xs',
        failed ? 'text-destructive' : 'text-muted-foreground',
        className
      )}
    >
      <Icon aria-hidden className="mt-0.5 size-3 shrink-0" />
      {notes[outcome]}
    </span>
  )
}
