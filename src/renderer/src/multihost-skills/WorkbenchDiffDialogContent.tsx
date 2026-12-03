import type { ComponentProps } from 'react'
import { DialogContent } from '@/components/ui/dialog'

export function WorkbenchDiffDialogContent(
  props: Pick<ComponentProps<typeof DialogContent>, 'surface' | 'children'>
) {
  return (
    <DialogContent
      {...props}
      scrollable
      className="flex h-[min(75vh,46rem)] w-[min(94vw,60rem)] max-w-none flex-col sm:max-w-none"
    />
  )
}
