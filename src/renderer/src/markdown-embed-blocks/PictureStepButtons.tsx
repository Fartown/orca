import type React from 'react'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { EmbedIconButton } from './EmbedIconButton'
import type { PictureSteps } from './picture-steps'

/** To the picture before and the one after: in the margins beside the card, or on a phone in its top row, where they take no height from it. */
export function PictureStepButtons({ steps }: { steps: PictureSteps }): React.JSX.Element {
  const t = useTranslate()
  const sides = [
    {
      by: -1,
      Icon: ChevronLeft,
      place: 'md:left-0',
      label: t('auto.components.editor.PanZoomImageDialog.previous', 'Previous image')
    },
    {
      by: 1,
      Icon: ChevronRight,
      place: 'md:right-0',
      label: t('auto.components.editor.PanZoomImageDialog.next', 'Next image')
    }
  ] as const
  return (
    <div className="mr-1 flex shrink-0 md:contents">
      {sides.map(({ by, Icon, place, label }) => (
        // Larger than the button: a press just beside it is not one on the page behind, which closes.
        <div
          key={by}
          className={cn(
            'flex items-center justify-center md:absolute md:top-1/2 md:h-40 md:w-10 md:-translate-y-1/2',
            place
          )}
        >
          <EmbedIconButton
            label={label}
            data-picture-step={by}
            disabled={!steps.canGo(by)}
            className="size-8 rounded-full text-muted-foreground hover:text-foreground pointer-coarse:size-10"
            onClick={() => steps.go(by)}
          >
            {steps.slow === by ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Icon className="size-4" />
            )}
          </EmbedIconButton>
        </div>
      ))}
    </div>
  )
}
