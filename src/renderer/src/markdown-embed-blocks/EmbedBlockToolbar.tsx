import type React from 'react'
import { Check, Copy, CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useClipboardTextCopyFeedback } from '@/hooks/clipboard/use-clipboard-text-copy-feedback'
import { useTranslate } from '@/i18n/use-translate'
import { toCodeClipboardText } from '@/lib/clipboard/clipboard-line-endings'

/**
 * The controls of an embed block, floating over its top edge while the reader points at it. Its
 * parent is the `group/embed` element, marked `data-pointed` while the pointer is over a frame in
 * it. An open menu keeps them there. Where nothing can hover they stay in place above the block.
 */
export function EmbedBlockToolbar({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div
      data-orca-export-hide="true"
      // The padding is part of the target, so the pointer can cross to the buttons.
      className="mx-auto w-fit pb-1.5 transition-opacity can-hover:pointer-events-none can-hover:absolute can-hover:bottom-full can-hover:left-1/2 can-hover:z-20 can-hover:-translate-x-1/2 can-hover:opacity-0 can-hover:group-hover/embed:pointer-events-auto can-hover:group-hover/embed:opacity-100 can-hover:group-data-[pointed]/embed:pointer-events-auto can-hover:group-data-[pointed]/embed:opacity-100 can-hover:has-[:focus-visible]:pointer-events-auto can-hover:has-[:focus-visible]:opacity-100 can-hover:has-[:popover-open]:pointer-events-auto can-hover:has-[:popover-open]:opacity-100"
    >
      <div className="flex items-center gap-0.5 rounded-md border border-border bg-background p-0.5 shadow-xs pointer-coarse:[&_button]:h-10 pointer-coarse:[&_button]:min-w-10">
        {children}
      </div>
    </div>
  )
}

/** A control that is only an icon; its name shows while the reader points at it. */
export function EmbedIconButton({
  label,
  ...button
}: Omit<React.ComponentProps<typeof Button>, 'aria-label' | 'title'> & {
  label: string
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={label} {...button} />
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

/** Copies the source of a block, and says beside the icon how that went. */
export function CopySourceButton({ source }: { source: string }): React.JSX.Element {
  const t = useTranslate()
  const { copyText, status } = useClipboardTextCopyFeedback(toCodeClipboardText(source))
  return (
    <EmbedIconButton
      label={t('markdownEmbedBlocks.copySource', 'Copy source')}
      size={status === 'idle' ? 'icon-xs' : 'xs'}
      onClick={() => void copyText()}
    >
      {status === 'copied' ? (
        <>
          <Check className="size-3.5" />
          {t('markdownEmbedBlocks.copied', 'Copied')}
        </>
      ) : status === 'failed' ? (
        <>
          <CircleAlert className="size-3.5 text-destructive" />
          {t('markdownEmbedBlocks.copyFailed', 'Could not copy')}
        </>
      ) : (
        <Copy className="size-3.5" />
      )}
    </EmbedIconButton>
  )
}
